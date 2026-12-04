"use server";

import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { MAX_USERNAME_LENGTH } from "@/server/auth/account-admin";
import { continueAfterPassword } from "@/server/auth/after-password";
import {
  knownDeviceToken,
  setLoginChallengeCookie,
  signInBrowser,
} from "@/server/auth/current-user";
import { attemptLogin } from "@/server/auth/login";
import { createChallenge } from "@/server/auth/login-challenges";
import {
  attemptPasskeyLogin,
  passkeyLoginOptions,
} from "@/server/auth/passkeys";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import {
  loginRateLimiter,
  passkeyOptionsLimiter,
} from "@/server/auth/rate-limit-instance";
import { hasTotp } from "@/server/auth/totp";
import { twoFactorRequired } from "@/server/auth/two-factor";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { clientIp } from "@/server/http/client-ip";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import type { LoginState } from "./LoginForm";

const LOGIN_FAILED =
  "Anmeldung fehlgeschlagen. Bitte Nutzername und Passwort prüfen.";

export async function loginAction(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let username: string;
  let password: string;
  try {
    username = formText(formData, "username", "Der Nutzername").trim();
    password = formText(formData, "password", "Das Passwort");
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }

  // Länger als jedes Konto: gar nicht erst prüfen und protokollieren.
  if (username.length > MAX_USERNAME_LENGTH) return { error: LOGIN_FAILED };

  const ip = clientIp(await headers());

  const db = getDb();
  const result = await attemptLogin(
    db,
    loginRateLimiter,
    ip,
    username,
    password,
    await knownDeviceToken(),
  );
  if (result.status === "rate-limited") {
    return { error: RATE_LIMITED_MESSAGE };
  }
  if (result.status === "invalid") {
    return { error: LOGIN_FAILED };
  }

  const { user } = result;
  // Ein Start-Passwort ersetzt der Nutzer zuerst durch ein eigenes, noch vor
  // dem zweiten Faktor: Wer nur das Start-Passwort kennt, richtet ihn so
  // nicht ein.
  if (user.passwordChangeRequired) {
    await setLoginChallengeCookie(
      await createChallenge(db, user.id, "passwort-aendern"),
      "passwort-aendern",
    );
    redirect("/login/passwort-aendern");
  }
  return continueAfterPassword(db, user, ip);
}

const PASSKEY_LOGIN_FAILED =
  "Anmeldung mit Passkey fehlgeschlagen. Ist der Passkey hier hinterlegt?";

const PASSKEYS_OFF = "Passkeys sind auf diesem Server nicht eingerichtet.";

const TOO_MANY_PASSKEY_STARTS =
  "Zu viele Anmeldeversuche. Bitte einen Moment warten.";

/** Die Abfrage für eine Anmeldung per Passkey, höchstens 30 je Adresse in fünf Minuten. */
export async function passkeyLoginOptionsAction(): Promise<
  ActionResult & { options?: PublicKeyCredentialRequestOptionsJSON }
> {
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  const ip = clientIp(await headers());
  if (!passkeyOptionsLimiter.tryReserve(ip, "passkey-anmeldung")) {
    return { error: TOO_MANY_PASSKEY_STARTS };
  }
  const options = await passkeyLoginOptions(getDb(), config);
  return options ? { options } : { error: TOO_MANY_PASSKEY_STARTS };
}

/**
 * Meldet mit der Antwort des Geräts auf {@link passkeyLoginOptionsAction} an:
 * Der Passkey ersetzt Passwort und zweiten Faktor.
 */
export async function passkeyLoginAction(
  response: unknown,
): Promise<ActionResult> {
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
  await signInBrowser(result.user, ip, "Passkey");
  redirect("/");
}
