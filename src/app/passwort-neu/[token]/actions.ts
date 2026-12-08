"use server";

import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { ActionResult } from "@/app/action-result";
import { passkeyLoginOptions } from "@/server/auth/passkeys";
import {
  findResetLink,
  notifyPasswordChanged,
  RESET_LINK_INVALID,
  type ResetProof,
  redeemResetLink,
} from "@/server/auth/password-reset";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import {
  loginRateLimiter,
  passkeyOptionsLimiter,
} from "@/server/auth/rate-limit-instance";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { clientIp } from "@/server/http/client-ip";
import { ValidationError } from "@/server/validation";

/** Wohin es nach dem Zurücksetzen geht: zur Anmeldung, mit Hinweis. */
export const AFTER_RESET = "/login?passwort-geaendert";

async function redeem(
  token: unknown,
  password: unknown,
  proof: ResetProof,
): Promise<ActionResult> {
  const ip = clientIp(await headers());
  let user: { id: string };
  try {
    user = await redeemResetLink(
      getDb(),
      loginRateLimiter,
      ip,
      token,
      password,
      proof,
    );
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  after(() => notifyPasswordChanged(getDb(), user.id));
  redirect(AFTER_RESET);
}

/**
 * Löst einen Rücksetzlink ein (Spezifikation 26): neues Passwort, bei einem
 * Konto mit TOTP dazu ein Code oder Wiederherstellungscode. Danach zur
 * Anmeldung; die Person bekommt einen Hinweis per E-Mail.
 */
export async function resetPasswordAction(
  token: unknown,
  password: unknown,
  code?: unknown,
): Promise<ActionResult> {
  return redeem(
    token,
    password,
    code === undefined || code === ""
      ? { kind: "none" }
      : { kind: "code", code },
  );
}

/** Die Abfrage für die Bestätigung per Passkey, nur zu einem gültigen Link. */
export async function resetPasskeyOptionsAction(
  token: unknown,
): Promise<ActionResult & { options?: PublicKeyCredentialRequestOptionsJSON }> {
  const config = webauthnConfig();
  const owner = await findResetLink(getDb(), token);
  if (!config || !owner?.passkey) return { error: RESET_LINK_INVALID };
  const ip = clientIp(await headers());
  if (!passkeyOptionsLimiter.tryReserve(ip, "passkey-anmeldung")) {
    return { error: RATE_LIMITED_MESSAGE };
  }
  return { options: await passkeyLoginOptions(getDb(), config) };
}

/** Wie {@link resetPasswordAction}, bestätigt mit einem Passkey des Kontos. */
export async function resetPasswordWithPasskeyAction(
  token: unknown,
  password: unknown,
  response: unknown,
): Promise<ActionResult> {
  return redeem(token, password, { kind: "passkey", response });
}
