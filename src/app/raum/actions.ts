"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { changeFrameOperation } from "@/app/rahmeneinsaetze/[id]/frame-operation-action";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import {
  ROOM_SIGNED_OUT,
  roomDeviceLabel,
} from "@/server/staging/room-devices";
import { currentRoomDevice } from "@/server/staging/room-session";
import {
  type ArrivalInput,
  acceptVehicle,
  type DepartureInput,
  departVehicle,
} from "@/server/staging/staging-stays";
import { ValidationError } from "@/server/validation";

/**
 * Die Actions eines Raumgeräts (Raumkonto, Spezifikation 19): Jede nimmt
 * Raum und Rahmeneinsatz aus der Anmeldung des Geräts, nie aus der Eingabe,
 * und schreibt unter dem Namen des Raums mit der Nummer des Geräts
 * („BR Nord · Raumgerät 2“), damit sich jede Änderung einem Gerät zuordnen
 * lässt.
 */
async function asRoom(
  run: (device: {
    frameOperationId: string;
    stationId: string;
    actor: string;
  }) => Promise<void>,
): Promise<ActionResult> {
  const device = await currentRoomDevice();
  if (!device) return { error: ROOM_SIGNED_OUT };
  const { error } = await changeFrameOperation(async () => {
    await run({ ...device, actor: roomDeviceLabel(device) });
    return device.frameOperationId;
  });
  revalidatePath("/raum");
  return error === undefined ? {} : { error };
}

/** Nimmt ein Fahrzeug im Raum des Geräts an. */
export async function acceptVehicleAsRoomAction(
  arrival: ArrivalInput,
): Promise<ActionResult> {
  return asRoom((device) =>
    acceptVehicle(getDb(), {
      frameOperationId: device.frameOperationId,
      stationId: device.stationId,
      arrival,
      actor: device.actor,
    }).then(() => undefined),
  );
}

/** Erfasst den Abgang eines Fahrzeugs aus dem Raum des Geräts. */
export async function departVehicleAsRoomAction(
  stayId: string,
  departure: DepartureInput,
  departedAt: string | null,
): Promise<ActionResult> {
  return asRoom(async (device) => {
    const db = getDb();
    if (!isUuid(stayId)) throw new ValidationError("Ungültige ID.");
    const { rows } = await db.query(
      "SELECT 1 FROM staging_stays WHERE id = $1 AND station_id = $2",
      [stayId, device.stationId],
    );
    // Ein Aufenthalt eines anderen Raums ist für dieses Gerät keiner.
    if (!rows[0]) throw new ValidationError("Aufenthalt nicht gefunden.");
    await departVehicle(db, {
      stayId,
      departure,
      departedAt,
      actor: device.actor,
    });
  });
}
