"use server";

import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { ActionResult } from "@/app/action-result";
import { WRONG_SECOND_FACTOR } from "@/app/login/login-messages";
import { requireHelfer, signInBrowser } from "@/server/auth/current-user";
import {
  attemptPasskeyLogin,
  passkeyLoginOptions,
} from "@/server/auth/passkeys";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import {
  loginRateLimiter,
  passkeyOptionsLimiter,
} from "@/server/auth/rate-limit-instance";
import { verifyUserTotp } from "@/server/auth/totp";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { markPresent } from "@/server/helfer/registration";
import { clientIp } from "@/server/http/client-ip";
import { removeSubscription, saveSubscription } from "@/server/push/push";
import { sendTestPush, webPushTransport } from "@/server/push/push-delivery";
import { ValidationError } from "@/server/validation";

/**
 * „Ich bin da“: Der angemeldete Helfer hat den Registrierungs-QR gescannt und
 * ist im Rahmeneinsatz anwesend.
 */
export async function markPresentAction(
  code: unknown,
): Promise<ActionResult & { frameOperation?: string }> {
  const user = await requireHelfer();
  try {
    const { name } = await markPresent(getDb(), code, user);
    revalidatePath("/h");
    return { frameOperation: name };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

const PASSKEYS_OFF = "Passkeys sind auf diesem Server nicht eingerichtet.";
const PASSKEY_LOGIN_FAILED =
  "Der Passkey hat nicht geklappt. Bitte noch einmal versuchen.";
const NOT_OWN_PASSKEY =
  "Dieser Passkey gehört nicht zu deinem Konto. Bitte den eigenen wählen.";

/**
 * Schritt nach oben zum zweiten Faktor (Spezifikation 24), etwa für die
 * UHS-Leitung: die Abfrage für einen Passkey des Geräts.
 */
export async function stepUpOptionsAction(): Promise<
  ActionResult & { options?: PublicKeyCredentialRequestOptionsJSON }
> {
  await requireHelfer();
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  const ip = clientIp(await headers());
  if (!passkeyOptionsLimiter.tryReserve(ip, "passkey-anmeldung")) {
    return { error: RATE_LIMITED_MESSAGE };
  }
  return { options: await passkeyLoginOptions(getDb(), config) };
}

/**
 * Bestätigt mit einem Passkey des eigenen Kontos: Die Sitzung wird durch
 * eine neue mit zweitem Faktor ersetzt, wie bei einer Anmeldung per Passkey.
 */
export async function stepUpPasskeyAction(
  response: unknown,
): Promise<ActionResult> {
  const user = await requireHelfer();
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  const ip = clientIp(await headers());
  const result = await attemptPasskeyLogin(
    getDb(),
    loginRateLimiter,
    ip,
    response,
    config,
  );
  if (result.status === "rate-limited") return { error: RATE_LIMITED_MESSAGE };
  if (result.status === "invalid") return { error: PASSKEY_LOGIN_FAILED };
  if (result.user.id !== user.id) return { error: NOT_OWN_PASSKEY };
  await signInBrowser(user, ip, "Passkey");
  revalidatePath("/h");
  return {};
}

/** Bestätigt mit dem Code der Authenticator-App des eigenen Kontos. */
export async function stepUpTotpAction(code: unknown): Promise<ActionResult> {
  const user = await requireHelfer();
  if (typeof code !== "string") return { error: WRONG_SECOND_FACTOR };
  const ip = clientIp(await headers());
  const attempt = await loginRateLimiter.attempt(ip, user.username, () =>
    verifyUserTotp(getDb(), user.id, code.trim()),
  );
  if (attempt.status === "rate-limited") return { error: RATE_LIMITED_MESSAGE };
  if (!attempt.result) return { error: WRONG_SECOND_FACTOR };
  await signInBrowser(user, ip, "Passwort und TOTP");
  revalidatePath("/h");
  return {};
}

/*
 * Benachrichtigungen (Spezifikation 24, Etappe 4): Der Helfer schaltet sie
 * je Gerät selbst ein und aus. Sie ergänzen die Alarmierung, ersetzen sie
 * nicht.
 */

/** Schaltet Benachrichtigungen für dieses Gerät ein (das Abo des Browsers). */
export async function enablePushAction(
  subscription: unknown,
): Promise<ActionResult> {
  const user = await requireHelfer();
  try {
    await saveSubscription(
      getDb(),
      user.id,
      subscription,
      (await headers()).get("user-agent"),
    );
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

/** Schaltet Benachrichtigungen für dieses Gerät aus. */
export async function disablePushAction(
  endpoint: unknown,
): Promise<ActionResult> {
  const user = await requireHelfer();
  await removeSubscription(getDb(), user.id, endpoint);
  return {};
}

/** „Test senden“: sofort an dieses Gerät, mit Rückmeldung. */
export async function testPushAction(
  endpoint: unknown,
): Promise<ActionResult & { message?: string }> {
  const user = await requireHelfer();
  const db = getDb();
  const result = await sendTestPush(
    db,
    webPushTransport(db),
    user.id,
    endpoint,
  );
  return result.ok ? { message: result.message } : { error: result.message };
}
