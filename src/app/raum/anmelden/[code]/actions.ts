"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { getDb } from "@/server/db/pg";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import { redeemRoomCode } from "@/server/staging/room-devices";
import { setRoomCookie } from "@/server/staging/room-session";
import { ValidationError } from "@/server/validation";

/**
 * Löst den Code aus dem QR-Code ein, setzt das Cookie des Raumgeräts und
 * führt in die Raumansicht. Braucht keine Anmeldung: Der Code ist sie.
 */
export async function redeemRoomCodeAction(
  code: string,
): Promise<ActionResult> {
  let frameOperationId: string;
  try {
    const device = await redeemRoomCode(getDb(), { code });
    await setRoomCookie(device.token);
    frameOperationId = device.frameOperationId;
  } catch (err) {
    if (err instanceof ValidationError) return { error: err.message };
    throw err;
  }
  // Die Führung sieht das neue Raumgerät am Raum.
  publishFrameOperationChanged(frameOperationId);
  redirect("/raum");
}
