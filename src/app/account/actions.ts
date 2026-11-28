"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { changePassword } from "@/server/auth/account-admin";
import {
  clearSessionCookie,
  currentSessionToken,
  requireUser,
  setSessionCookie,
} from "@/server/auth/current-user";
import { createSession } from "@/server/auth/login";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { loginRateLimiter } from "@/server/auth/rate-limit-instance";
import {
  deleteOtherSessionsOfUser,
  deleteSession,
} from "@/server/auth/sessions";
import {
  confirmTotpEnrollment,
  disableTotp,
  hasTotp,
  pendingTotpEnrollment,
  regenerateRecoveryCodes,
} from "@/server/auth/totp";
import { getDb } from "@/server/db/pg";
import { clientIpFromForwardedFor } from "@/server/http/client-ip";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import type { EnrollmentState } from "../login/2fa-einrichten/EnrollmentForm";
import type { ChangePasswordState } from "./ChangePasswordForm";
import type { TotpCodeState } from "./TwoFactorPanel";

export async function changePasswordAction(
  _prev: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const user = await requireUser();
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  const ip = clientIpFromForwardedFor((await headers()).get("x-forwarded-for"));
  try {
    await changePassword(
      getDb(),
      loginRateLimiter,
      ip,
      user.id,
      formText(formData, "currentPassword", "Das aktuelle Passwort"),
      formText(formData, "password", "Das neue Passwort"),
    );
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  // changePassword hat alle Sessions widerrufen – dieses Gerät neu anmelden.
  const { token, expiresAt } = await createSession(getDb(), user.id);
  await setSessionCookie(token, expiresAt);
  return { success: true };
}

export async function logoutAction(): Promise<void> {
  const token = await currentSessionToken();
  if (token) await deleteSession(getDb(), token);
  await clearSessionCookie();
  redirect("/login");
}

export async function logoutOtherSessionsAction(): Promise<ActionResult> {
  const user = await requireUser();
  const token = await currentSessionToken();
  if (token) await deleteOtherSessionsOfUser(getDb(), user.id, token);
  return {};
}

/** Beginnt die freiwillige Einrichtung von TOTP: QR-Code und Schlüssel. */
export async function startTotpSetupAction(): Promise<
  ActionResult & { uri?: string; secret?: string }
> {
  const user = await requireUser();
  const db = getDb();
  if (await hasTotp(db, user.id)) {
    return { error: "Die Zwei-Faktor-Anmeldung ist schon eingerichtet." };
  }
  return pendingTotpEnrollment(db, user.id);
}

export async function confirmTotpSetupAction(
  _prev: EnrollmentState,
  formData: FormData,
): Promise<EnrollmentState> {
  const user = await requireUser();
  const read = await readCode(formData);
  if ("error" in read) return read;
  const ip = await requestIp();
  try {
    const attempt = await loginRateLimiter.attempt(ip, user.username, () =>
      confirmTotpEnrollment(getDb(), user.id, read.code),
    );
    if (attempt.status === "rate-limited")
      return { error: RATE_LIMITED_MESSAGE };
    return { recoveryCodes: attempt.result };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

export async function regenerateRecoveryCodesAction(
  _prev: TotpCodeState,
  formData: FormData,
): Promise<TotpCodeState> {
  const user = await requireUser();
  const read = await readCode(formData);
  if ("error" in read) return read;
  const attempt = await loginRateLimiter.attempt(
    await requestIp(),
    user.username,
    () => regenerateRecoveryCodes(getDb(), user.id, read.code),
  );
  if (attempt.status === "rate-limited") return { error: RATE_LIMITED_MESSAGE };
  if (!attempt.result) return { error: WRONG_CODE };
  return { recoveryCodes: attempt.result };
}

/** Schaltet TOTP ab, wo es keine Pflicht ist; andere Sitzungen enden. */
export async function disableTotpAction(
  _prev: TotpCodeState,
  formData: FormData,
): Promise<TotpCodeState> {
  const user = await requireUser();
  const read = await readCode(formData);
  if ("error" in read) return read;
  const db = getDb();
  try {
    const attempt = await loginRateLimiter.attempt(
      await requestIp(),
      user.username,
      () => disableTotp(db, user.id, read.code),
    );
    if (attempt.status === "rate-limited")
      return { error: RATE_LIMITED_MESSAGE };
    if (!attempt.result) return { error: WRONG_CODE };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  const token = await currentSessionToken();
  if (token) await deleteOtherSessionsOfUser(db, user.id, token);
  return { disabled: true };
}

const WRONG_CODE = "Der Code stimmt nicht.";

async function readCode(
  formData: FormData,
): Promise<{ code: string } | { error: string }> {
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  try {
    return { code: formText(formData, "code", "Der Code").trim() };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

async function requestIp(): Promise<string> {
  return clientIpFromForwardedFor((await headers()).get("x-forwarded-for"));
}
