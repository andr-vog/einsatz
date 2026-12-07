"use server";

import type { ActionResult } from "@/app/action-result";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { actorName } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import { frameOperationOfStation } from "@/server/frame-operations/frame-operation-of";
import {
  createRoomCode,
  signOutRoomDevices,
} from "@/server/staging/room-devices";
import type { RoomCodeResult } from "@/staging/RoomDevicesDialog";
import { changeFrameOperation } from "./frame-operation-action";

/**
 * Erzeugt einen QR-Code, mit dem sich genau ein Smartphone als Raumgerät des
 * Bereitstellungsraums anmeldet (Raumkonto, nur Admin und Führung).
 */
export async function createRoomCodeAction(
  stationId: string,
): Promise<RoomCodeResult> {
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationOfStation(stationId),
  );
  let created: { code: string; expiresAt: Date } | undefined;
  const { error } = await changeFrameOperation(async () => {
    const result = await createRoomCode(getDb(), {
      stationId,
      actor: actorName(user),
    });
    created = result;
    return result.frameOperationId;
  });
  if (error !== undefined || !created) return { error };
  return { code: created.code, expiresAt: created.expiresAt.toISOString() };
}

/** Meldet alle Raumgeräte des Bereitstellungsraums ab. */
export async function signOutRoomDevicesAction(
  stationId: string,
): Promise<ActionResult> {
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationOfStation(stationId),
  );
  const { error } = await changeFrameOperation(() =>
    signOutRoomDevices(getDb(), { stationId, actor: actorName(user) }),
  );
  return error === undefined ? {} : { error };
}
