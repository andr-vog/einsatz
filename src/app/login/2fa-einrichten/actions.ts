"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  clearLoginChallengeCookie,
  loginChallengeToken,
  signInBrowser,
} from "@/server/auth/current-user";
import {
  countChallengeFailure,
  deleteChallenge,
  findChallenge,
} from "@/server/auth/login-challenges";
import { confirmTotpEnrollment, hasTotp } from "@/server/auth/totp";
import { getDb } from "@/server/db/pg";
import { clientIpFromForwardedFor } from "@/server/http/client-ip";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import { LOGIN_EXPIRED } from "../login-messages";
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
  const db = getDb();
  const token = await loginChallengeToken();
  const challenge = token
    ? await findChallenge(db, token, "einrichtung")
    : null;
  if (!token || !challenge) return { error: LOGIN_EXPIRED, restart: true };

  let recoveryCodes: string[];
  try {
    recoveryCodes = await confirmTotpEnrollment(db, challenge.userId, code);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    const { ended } = await countChallengeFailure(db, token);
    if (!ended) return { error: error.message };
    await clearLoginChallengeCookie();
    return { error: LOGIN_EXPIRED, restart: true };
  }
  return { recoveryCodes };
}

/**
 * Meldet den Browser an, sobald die Codes notiert sind: nur mit gültiger
 * Vor-Anmeldung und eingerichtetem TOTP, sonst zurück zur Anmeldung.
 */
export async function finishEnrollmentAction(): Promise<void> {
  const db = getDb();
  const token = await loginChallengeToken();
  const challenge = token
    ? await findChallenge(db, token, "einrichtung")
    : null;
  if (!token || !challenge || !(await hasTotp(db, challenge.userId))) {
    redirect("/login");
  }
  await deleteChallenge(db, token);
  await clearLoginChallengeCookie();
  const ip = clientIpFromForwardedFor((await headers()).get("x-forwarded-for"));
  await signInBrowser(
    { id: challenge.userId, username: challenge.username },
    ip,
    "Passwort und TOTP",
  );
  redirect("/operations");
}
