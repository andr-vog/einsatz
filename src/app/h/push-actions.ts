"use server";

import { headers } from "next/headers";
import type { ActionResult } from "@/app/action-result";
import { requireMyService } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { removeSubscription, saveSubscription } from "@/server/push/push";
import { sendTestPush, webPushTransport } from "@/server/push/push-delivery";
import { ValidationError } from "@/server/validation";

/*
 * Benachrichtigungen (Spezifikation 24, Etappe 4): Helfer, Führung und Admin
 * schalten sie unter „Mein Dienst“ je Gerät selbst ein und aus. Sie ergänzen die Alarmierung, ersetzen sie
 * nicht.
 */

/** Schaltet Benachrichtigungen für dieses Gerät ein (das Abo des Browsers). */
export async function enablePushAction(
  subscription: unknown,
): Promise<ActionResult> {
  const user = await requireMyService();
  try {
    await saveSubscription(
      getDb(),
      user.id,
      subscription,
      (await headers()).get("user-agent"),
    );
    return {};
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

/** Schaltet Benachrichtigungen für dieses Gerät aus. */
export async function disablePushAction(
  endpoint: unknown,
): Promise<ActionResult> {
  const user = await requireMyService();
  await removeSubscription(getDb(), user.id, endpoint);
  return {};
}

/** „Test senden“: sofort an dieses Gerät, mit Rückmeldung. */
export async function testPushAction(
  endpoint: unknown,
): Promise<ActionResult & { message?: string }> {
  const user = await requireMyService();
  const db = getDb();
  const result = await sendTestPush(
    db,
    webPushTransport(db),
    user.id,
    endpoint,
  );
  return result.ok ? { message: result.message } : { error: result.message };
}
