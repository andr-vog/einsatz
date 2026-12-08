"use server";

import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { ActionResult } from "@/app/action-result";
import {
  changePassword,
  confirmCurrentPassword,
} from "@/server/auth/account-admin";
import {
  changeOwnEmail,
  notifyEmailChanged,
} from "@/server/auth/account-email";
import {
  clearSessionCookie,
  currentSessionToken,
  requireAccountHolder,
  setSessionCookie,
} from "@/server/auth/current-user";
import { createSession } from "@/server/auth/login";
import {
  addPasskey,
  deletePasskey,
  passkeyRegistrationOptions,
} from "@/server/auth/passkeys";
import { notifyPasswordChanged } from "@/server/auth/password-reset";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { loginRateLimiter } from "@/server/auth/rate-limit-instance";
import {
  deleteOtherSessionsOfUser,
  deleteSession,
  sessionHasSecondFactor,
} from "@/server/auth/sessions";
import {
  confirmTotpEnrollment,
  disableTotp,
  type EnrollmentResult,
  hasTotp,
  pendingTotpEnrollment,
  regenerateRecoveryCodes,
} from "@/server/auth/totp";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { getDb } from "@/server/db/pg";
import { clientIp } from "@/server/http/client-ip";
import { setDevicePin } from "@/server/patient-records/patient-devices";
import {
  assertUuid,
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import type { EnrollmentState } from "../login/2fa-einrichten/EnrollmentForm";
import { WRONG_ENROLLMENT_CODE } from "../login/login-messages";
import type { ChangePasswordState } from "./ChangePasswordForm";
import type { TotpCodeState } from "./TwoFactorPanel";

export async function changePasswordAction(
  _prev: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const user = await requireAccountHolder();
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  const ip = clientIp(await headers());
  const token = await currentSessionToken();
  const secondFactor = token
    ? await sessionHasSecondFactor(getDb(), token)
    : false;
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
  // changePassword hat alle Sessions widerrufen – dieses Gerät neu anmelden,
  // mit oder ohne zweiten Faktor wie die bisherige Sitzung.
  const renewed = await createSession(
    getDb(),
    user.id,
    Date.now(),
    secondFactor,
  );
  await setSessionCookie(renewed.token, renewed.expiresAt);
  after(() => notifyPasswordChanged(getDb(), user.id));
  return { success: true };
}

/**
 * Ändert die eigene E-Mail-Adresse (Spezifikation 26), nach dem aktuellen
 * Passwort. Sie gilt sofort; die bisherige Adresse bekommt einen Hinweis.
 */
export async function changeEmailAction(
  email: unknown,
  currentPassword: unknown,
): Promise<ActionResult> {
  const user = await requireAccountHolder();
  if (typeof currentPassword !== "string") {
    return { error: "Das aktuelle Passwort muss Text sein." };
  }
  try {
    const change = await changeOwnEmail(
      getDb(),
      loginRateLimiter,
      await requestIp(),
      user.id,
      currentPassword,
      email,
    );
    if (change) after(() => notifyEmailChanged(change));
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

export async function logoutAction(): Promise<void> {
  const token = await currentSessionToken();
  if (token) await deleteSession(getDb(), token);
  await clearSessionCookie();
  // Die Anmeldeseite löscht danach die Offline-Daten des Geräts.
  redirect("/login?abgemeldet");
}

export async function logoutOtherSessionsAction(): Promise<ActionResult> {
  const user = await requireAccountHolder();
  const token = await currentSessionToken();
  if (token) await deleteOtherSessionsOfUser(getDb(), user.id, token);
  return {};
}

/**
 * Beginnt die freiwillige Einrichtung nach dem aktuellen Passwort: QR-Code
 * und Schlüssel, an diese Sitzung gebunden. Eine übernommene Sitzung allein
 * richtet so keinen zweiten Faktor ein, der den Inhaber aussperrt.
 */
export async function startTotpSetupAction(
  currentPassword: unknown,
): Promise<ActionResult & { uri?: string; secret?: string }> {
  const user = await requireAccountHolder();
  const db = getDb();
  if (typeof currentPassword !== "string") {
    return { error: "Das aktuelle Passwort muss Text sein." };
  }
  if (await hasTotp(db, user.id)) {
    return { error: "Die Zwei-Faktor-Anmeldung ist schon eingerichtet." };
  }
  const token = await currentSessionToken();
  if (!token) return { error: SETUP_EXPIRED };
  try {
    await confirmCurrentPassword(
      db,
      loginRateLimiter,
      await requestIp(),
      user.id,
      currentPassword,
    );
    return await pendingTotpEnrollment(db, { session: token });
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

export async function confirmTotpSetupAction(
  _prev: EnrollmentState,
  formData: FormData,
): Promise<EnrollmentState> {
  const user = await requireAccountHolder();
  const read = await readCode(formData);
  if ("error" in read) return read;
  const token = await currentSessionToken();
  if (!token) return { error: SETUP_EXPIRED };
  const outcome: { result: EnrollmentResult } = {
    result: { status: "expired" },
  };
  const attempt = await loginRateLimiter.attempt(
    await requestIp(),
    user.username,
    async () => {
      outcome.result = await confirmTotpEnrollment(
        getDb(),
        { session: token },
        read.code,
      );
      return outcome.result.status === "ok";
    },
  );
  if (attempt.status === "rate-limited") return { error: RATE_LIMITED_MESSAGE };
  const { result } = outcome;
  if (result.status === "ok") return { recoveryCodes: result.recoveryCodes };
  if (result.status === "invalid") return { error: WRONG_ENROLLMENT_CODE };
  return { error: SETUP_EXPIRED };
}

const SETUP_EXPIRED =
  "Die Einrichtung ist abgelaufen. Bitte die Seite neu laden und neu beginnen.";

/** Neue Wiederherstellungscodes nach aktuellem Passwort und Code aus der App. */
export async function regenerateRecoveryCodesAction(
  _prev: TotpCodeState,
  formData: FormData,
): Promise<TotpCodeState> {
  const user = await requireAccountHolder();
  const read = await readCode(formData);
  if ("error" in read) return read;
  const confirmed = await confirmPassword(user.id, read.currentPassword);
  if (confirmed) return confirmed;
  const attempt = await loginRateLimiter.attempt(
    await requestIp(),
    user.username,
    () => regenerateRecoveryCodes(getDb(), user.id, read.code),
  );
  if (attempt.status === "rate-limited") return { error: RATE_LIMITED_MESSAGE };
  if (!attempt.result) return { error: WRONG_CODE };
  return { recoveryCodes: attempt.result };
}

/**
 * Schaltet TOTP nach aktuellem Passwort und Code aus der App ab, wo es keine
 * Pflicht ist; andere Sitzungen enden.
 */
export async function disableTotpAction(
  _prev: TotpCodeState,
  formData: FormData,
): Promise<TotpCodeState> {
  const user = await requireAccountHolder();
  const read = await readCode(formData);
  if ("error" in read) return read;
  const confirmed = await confirmPassword(user.id, read.currentPassword);
  if (confirmed) return confirmed;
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

/**
 * Das aktuelle Passwort, gezählt wie an der Anmeldung (Limit, Kontosperre,
 * Systemprotokoll); `null`, wenn es stimmt, sonst die Meldung.
 */
async function confirmPassword(
  userId: string,
  currentPassword: string,
): Promise<{ error: string } | null> {
  try {
    await confirmCurrentPassword(
      getDb(),
      loginRateLimiter,
      await requestIp(),
      userId,
      currentPassword,
    );
    return null;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

async function readCode(
  formData: FormData,
): Promise<{ code: string; currentPassword: string } | { error: string }> {
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  try {
    return {
      code: formText(formData, "code", "Der Code").trim(),
      currentPassword: formData.has("currentPassword")
        ? formText(formData, "currentPassword", "Das aktuelle Passwort")
        : "",
    };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

async function requestIp(): Promise<string> {
  return clientIp(await headers());
}

const PASSKEYS_OFF = "Passkeys sind auf diesem Server nicht eingerichtet.";

/**
 * Beginnt das Hinzufügen eines Passkeys: Erst das aktuelle Passwort, damit
 * eine übernommene Sitzung allein keinen dauerhaften Zugang anlegen kann;
 * dann die Abfrage für das Gerät.
 */
export async function passkeyRegistrationOptionsAction(
  currentPassword: unknown,
): Promise<
  ActionResult & { options?: PublicKeyCredentialCreationOptionsJSON }
> {
  const user = await requireAccountHolder();
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  if (typeof currentPassword !== "string") {
    return { error: "Das aktuelle Passwort muss Text sein." };
  }
  const db = getDb();
  try {
    await confirmCurrentPassword(
      db,
      loginRateLimiter,
      await requestIp(),
      user.id,
      currentPassword,
    );
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  return { options: await passkeyRegistrationOptions(db, user, config) };
}

/** Speichert den Passkey, den das Gerät auf die Abfrage hin angelegt hat. */
export async function addPasskeyAction(
  name: unknown,
  response: unknown,
): Promise<ActionResult> {
  const user = await requireAccountHolder();
  const config = webauthnConfig();
  if (!config) return { error: PASSKEYS_OFF };
  try {
    await addPasskey(getDb(), user, name, response, config);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  return {};
}

/**
 * Entfernt einen Passkey des eigenen Kontos nach dem aktuellen Passwort, damit
 * eine übernommene Sitzung allein die Passkeys nicht abräumen kann. Meist ist
 * ein Gerät verloren: Alle anderen Sitzungen enden, auch die auf diesem Gerät.
 */
export async function deletePasskeyAction(
  id: unknown,
  currentPassword: unknown,
): Promise<ActionResult> {
  const user = await requireAccountHolder();
  try {
    assertUuid(id);
    if (typeof currentPassword !== "string") {
      return { error: "Das aktuelle Passwort muss Text sein." };
    }
    const db = getDb();
    await confirmCurrentPassword(
      db,
      loginRateLimiter,
      await requestIp(),
      user.id,
      currentPassword,
    );
    await deletePasskey(db, user, id);
    const token = await currentSessionToken();
    if (token) await deleteOtherSessionsOfUser(db, user.id, token);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  return {};
}

/**
 * Setzt die persönliche Tablet-PIN (Spezifikation 24, Etappe 3b), mit der
 * die Person ein UHS-Tablet ihrer UHS entsperrt.
 */
export async function setDevicePinAction(pin: string): Promise<ActionResult> {
  const user = await requireAccountHolder();
  try {
    await setDevicePin(getDb(), user.id, pin);
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}
