"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { signInBrowser } from "@/server/auth/current-user";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { registrationLimiter } from "@/server/auth/rate-limit-instance";
import { getDb } from "@/server/db/pg";
import { registerHelfer } from "@/server/helfer/registration";
import { clientIp } from "@/server/http/client-ip";
import { ValidationError } from "@/server/validation";

/**
 * Registriert über den Registrierungs-QR. Ein neues Konto ist auf diesem
 * Gerät gleich angemeldet; der Name eines vorab angelegten Helfers wartet auf
 * die Führung (`waiting`, mit dem Nutzernamen für die spätere Anmeldung).
 */
export async function registerAction(
  code: unknown,
  input: unknown,
): Promise<ActionResult & { waiting?: string }> {
  const ip = clientIp(await headers());
  if (!registrationLimiter.tryReserve(ip, "registrierung")) {
    return { error: RATE_LIMITED_MESSAGE };
  }
  let result: Awaited<ReturnType<typeof registerHelfer>>;
  try {
    result = await registerHelfer(getDb(), code, input);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  if (result.kind === "zuordnung") return { waiting: result.username };
  await signInBrowser(
    { id: result.userId, username: result.username },
    ip,
    "Passwort über Registrierungs-QR",
  );
  redirect("/h");
}
