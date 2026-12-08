"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import type { ActionResult } from "@/app/action-result";
import {
  MAX_RESET_INPUT_LENGTH,
  passwordResetAvailable,
  requestPasswordReset,
} from "@/server/auth/password-reset";
import { passwordResetLimiter } from "@/server/auth/rate-limit-instance";
import { getDb } from "@/server/db/pg";
import { clientIp } from "@/server/http/client-ip";

export const RESET_UNAVAILABLE =
  "Passwort zurücksetzen per E-Mail ist hier nicht eingerichtet. Bitte wende dich an die Führung.";
export const RESET_INPUT_MISSING =
  "Bitte Nutzername oder E-Mail-Adresse eingeben.";

/**
 * „Passwort vergessen“ (Spezifikation 26): Die Antwort sagt nie, ob es ein
 * passendes Konto gibt. Gesucht und verschickt wird erst nach der Antwort,
 * damit auch die Antwortzeit nichts verrät; über dem Limit je Adresse
 * (5 in 15 Minuten) gar nicht, bei gleicher Antwort.
 */
export async function requestPasswordResetAction(
  input: unknown,
): Promise<ActionResult> {
  if (!passwordResetAvailable()) return { error: RESET_UNAVAILABLE };
  if (
    typeof input !== "string" ||
    !input.trim() ||
    input.length > MAX_RESET_INPUT_LENGTH
  ) {
    return { error: RESET_INPUT_MISSING };
  }
  const ip = clientIp(await headers());
  if (passwordResetLimiter.tryReserve(ip, "passwort-vergessen")) {
    after(() =>
      requestPasswordReset(getDb(), input, ip).catch((error) =>
        console.error("Passwort vergessen nicht bearbeitet:", error),
      ),
    );
  }
  return {};
}
