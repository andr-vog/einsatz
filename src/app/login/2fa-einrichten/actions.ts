"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { lockedUntil } from "@/server/auth/account-lock";
import {
  clearLoginChallengeCookie,
  loginChallengeToken,
  signInBrowser,
} from "@/server/auth/current-user";
import {
  deleteChallenge,
  findConfirmedEnrollment,
} from "@/server/auth/login-challenges";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { confirmTotpEnrollment } from "@/server/auth/totp";
import { getDb } from "@/server/db/pg";
import { clientIpFromForwardedFor } from "@/server/http/client-ip";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import { LOGIN_EXPIRED, WRONG_ENROLLMENT_CODE } from "../login-messages";
import type { EnrollmentState } from "./EnrollmentForm";

/**
 * Bestätigt die Pflicht-Einrichtung bei der Anmeldung: Stimmt der Code, ist
 * TOTP an, und die Wiederherstellungscodes kommen einmalig zurück. Angemeldet
 * wird erst mit {@link finishEnrollmentAction}: Ein Cookie hier ließe Next
 * die Seite neu laden, und die Codes wären weg, bevor jemand sie notiert.
 */
export async function confirmEnrollmentAction(
  _prev: EnrollmentState,
  formData: FormData,
): Promise<EnrollmentState> {
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let code: string;
  try {
    code = formText(formData, "code", "Der Code").trim();
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  const token = await loginChallengeToken();
  if (!token) return { error: LOGIN_EXPIRED, restart: true };

  const result = await confirmTotpEnrollment(
    getDb(),
    { challenge: token },
    code,
  );
  if (result.status === "ok") return { recoveryCodes: result.recoveryCodes };
  if (result.status === "invalid") return { error: WRONG_ENROLLMENT_CODE };
  await clearLoginChallengeCookie();
  return result.status === "locked"
    ? { error: RATE_LIMITED_MESSAGE, restart: true }
    : { error: LOGIN_EXPIRED, restart: true };
}

/**
 * Meldet den Browser an, sobald die Codes notiert sind: nur, wenn genau
 * diese Vor-Anmeldung TOTP eingerichtet hat und das Konto nicht gesperrt
 * ist, sonst zurück zur Anmeldung.
 */
export async function finishEnrollmentAction(): Promise<void> {
  const db = getDb();
  const token = await loginChallengeToken();
  const challenge = token ? await findConfirmedEnrollment(db, token) : null;
  if (!token || !challenge) redirect("/login");
  await deleteChallenge(db, token);
  await clearLoginChallengeCookie();
  if (await lockedUntil(db, challenge.username)) redirect("/login");
  const ip = clientIpFromForwardedFor((await headers()).get("x-forwarded-for"));
  await signInBrowser(
    { id: challenge.userId, username: challenge.username },
    ip,
    "Passwort und TOTP",
  );
  redirect("/rahmeneinsaetze");
}
