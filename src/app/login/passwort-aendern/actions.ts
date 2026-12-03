"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { replaceStartPassword } from "@/server/auth/account-admin";
import { lockedUntil } from "@/server/auth/account-lock";
import { continueAfterPassword } from "@/server/auth/after-password";
import {
  clearLoginChallengeCookie,
  loginChallengeToken,
} from "@/server/auth/current-user";
import { deleteChallenge, findChallenge } from "@/server/auth/login-challenges";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { getDb } from "@/server/db/pg";
import { clientIp } from "@/server/http/client-ip";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import { LOGIN_EXPIRED } from "../login-messages";
import type { StartPasswordState } from "./StartPasswordForm";

/**
 * Ersetzt bei der Anmeldung das Start-Passwort durch ein eigenes und setzt
 * die Anmeldung fort, mit zweitem Faktor, wo er gilt. Nur mit gültiger
 * Vor-Anmeldung für diesen Schritt und nicht, solange das Konto gesperrt ist.
 */
export async function replaceStartPasswordAction(
  _prev: StartPasswordState,
  formData: FormData,
): Promise<StartPasswordState> {
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let password: string;
  let repeat: string;
  try {
    password = formText(formData, "password", "Das neue Passwort");
    repeat = formText(formData, "repeat", "Die Wiederholung");
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  const db = getDb();
  const token = await loginChallengeToken();
  const challenge = token
    ? await findChallenge(db, token, "passwort-aendern")
    : null;
  if (!token || !challenge) return { error: LOGIN_EXPIRED, restart: true };
  if (await lockedUntil(db, challenge.username)) {
    await deleteChallenge(db, token);
    await clearLoginChallengeCookie();
    return { error: RATE_LIMITED_MESSAGE, restart: true };
  }
  if (password !== repeat) {
    return { error: "Die beiden Passwörter stimmen nicht überein." };
  }
  try {
    await replaceStartPassword(db, challenge.userId, password);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  await deleteChallenge(db, token);
  await clearLoginChallengeCookie();
  await continueAfterPassword(
    db,
    {
      id: challenge.userId,
      username: challenge.username,
      role: challenge.role,
    },
    clientIp(await headers()),
  );
  redirect("/");
}
