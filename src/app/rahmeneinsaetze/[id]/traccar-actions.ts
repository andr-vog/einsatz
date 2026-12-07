"use server";

import type { ActionResult } from "@/app/action-result";
import { requireRight } from "@/server/auth/current-user";
import { actorName } from "@/server/auth/users";
import { traccar } from "@/server/traccar/traccar";
import {
  applyTraccarPositions,
  assignTraccarDevice,
  unassignTraccarDevice,
} from "@/server/traccar/traccar-assignments";
import { ValidationError } from "@/server/validation";
import { frameOperationAction } from "./frame-operation-action";

const NOT_SET_UP = "Traccar ist nicht eingerichtet.";
const UNREACHABLE = "Traccar ist nicht erreichbar.";

export interface TraccarDeviceItem {
  id: number;
  name: string;
  status: string;
  lastUpdate: string | null;
}

export async function listTraccarDevicesAction(): Promise<
  ActionResult & { devices?: TraccarDeviceItem[] }
> {
  await requireRight("einsätze-führen");
  const runtime = traccar();
  if (!runtime) return { error: NOT_SET_UP };
  try {
    const devices = await runtime.client.devices();
    return {
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        lastUpdate: d.lastUpdate?.toISOString() ?? null,
      })),
    };
  } catch (error) {
    console.error("Traccar-Geräte nicht abrufbar:", error);
    return { error: UNREACHABLE };
  }
}

/**
 * Den Gerätenamen fürs Protokoll holt der Server selbst bei Traccar; der
 * Browser nennt nur die ID. Eine schon bekannte Position übernimmt das
 * Kartenzeichen sofort.
 */
export async function assignTraccarDeviceAction(
  frameOperationId: string,
  symbolId: string,
  deviceId: number,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      const runtime = traccar();
      if (!runtime) throw new ValidationError(NOT_SET_UP);
      if (!Number.isSafeInteger(deviceId) || deviceId <= 0) {
        throw new ValidationError("Ungültiges Traccar-Gerät.");
      }
      const device = (await runtime.client.devices()).find(
        (d) => d.id === deviceId,
      );
      if (!device) throw new ValidationError("Traccar-Gerät nicht gefunden.");
      await assignTraccarDevice(
        db,
        frameOperationId,
        symbolId,
        device,
        actorName(user),
      );
      const latest = runtime.feed.latest(device.id);
      if (latest) await applyTraccarPositions(db, [latest]);
      return frameOperationId;
    },
    UNREACHABLE,
  );
}

export async function unassignTraccarDeviceAction(
  frameOperationId: string,
  symbolId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await unassignTraccarDevice(
        db,
        frameOperationId,
        symbolId,
        actorName(user),
      );
      return frameOperationId;
    },
  );
}
