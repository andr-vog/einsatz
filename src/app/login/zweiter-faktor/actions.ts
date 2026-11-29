"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  clearLoginChallengeCookie,
  loginChallengeToken,
  signInBrowser,
} from "@/server/auth/current-user";
import { verifySecondFactor } from "@/server/auth/login";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { loginRateLimiter } from "@/server/auth/rate-limit-instance";
import { getDb } from "@/server/db/pg";
import { clientIpFromForwardedFor } from "@/server/http/client-ip";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import { LOGIN_EXPIRED, WRONG_SECOND_FACTOR } from "../login-messages";
import type { SecondFactorState } from "./SecondFactorForm";

/** Zweiter Schritt der Anmeldung: TOTP-Code oder Wiederherstellungscode. */
export async function secondFactorAction(
  _prev: SecondFactorState,
  formData: FormData,
): Promise<SecondFactorState> {
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let code: string;
  try {
    code = formText(formData, "code", "Der Code");
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  const token = await loginChallengeToken();
  if (!token) return { error: LOGIN_EXPIRED, restart: true };
  const ip = clientIpFromForwardedFor((await headers()).get("x-forwarded-for"));

  const result = await verifySecondFactor(
    getDb(),
    loginRateLimiter,
    token,
    code,
    ip,
  );
  if (result.status === "invalid") return { error: WRONG_SECOND_FACTOR };
  // Das IP-Limit bremst nur; die Vor-Anmeldung gilt weiter.
  if (result.status === "rate-limited") return { error: RATE_LIMITED_MESSAGE };
  await clearLoginChallengeCookie();
  if (result.status === "expired")
    return { error: LOGIN_EXPIRED, restart: true };
  if (result.status === "locked") {
    return { error: RATE_LIMITED_MESSAGE, restart: true };
  }
  await signInBrowser(
    { id: result.user.userId, username: result.user.username },
    ip,
    result.method,
  );
  redirect("/rahmeneinsaetze");
}
