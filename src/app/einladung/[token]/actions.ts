"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { signInBrowser } from "@/server/auth/current-user";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { registrationLimiter } from "@/server/auth/rate-limit-instance";
import { getDb } from "@/server/db/pg";
import { redeemInvitation } from "@/server/helfer/invitations";
import { clientIp } from "@/server/http/client-ip";
import { ValidationError } from "@/server/validation";

/**
 * Löst eine Einladung ein: Der Helfer setzt sein Passwort und ist auf diesem
 * Gerät gleich angemeldet.
 */
export async function redeemInvitationAction(
  token: unknown,
  password: unknown,
): Promise<ActionResult> {
  const ip = clientIp(await headers());
  const reservation = registrationLimiter.tryReserve(ip, "einladung");
  if (!reservation) return { error: RATE_LIMITED_MESSAGE };
  let user: { id: string; username: string };
  try {
    user = await redeemInvitation(getDb(), token, password);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  await signInBrowser(user, ip, "Passwort über Einladung");
  redirect("/h");
}
