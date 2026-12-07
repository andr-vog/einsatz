import { randomUUID } from "node:crypto";
import {
  DEVICE_KINDS,
  type DeviceKind,
  deviceKindLabel,
  stationKindOf,
} from "@/devices/device-kinds";
import { frameOperationNumber } from "@/frame-operations/frame-operation-number";
import type { Db, Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { assertUuid, ValidationError } from "@/server/validation";

/*
 * Funktionskonten für ortsfeste Geräte (Spezifikation 24, Etappe 3): Je
 * Dienst teilt die Führung ein Gerät einem Rahmeneinsatz zu; nur dort hat es
 * Rechte, und nur, solange der Rahmeneinsatz nicht abgeschlossen ist. Eine
 * Anzeige zeigt dann sein Dashboard.
 */

export type { DeviceKind } from "@/devices/device-kinds";

/** Wem ein Gerät gerade zugeteilt ist. */
export interface DeviceAllocation {
  frameOperationId: string;
  frameOperationNumber: string;
  frameOperationName: string;
  kind: DeviceKind;
  /** UHS-Tablet: seine UHS; Anzeige: null. */
  stationId: string | null;
}

/**
 * Die offene Zuteilung des Geräts an einen nicht abgeschlossenen
 * Rahmeneinsatz, sonst null.
 */
export async function allocationOf(
  db: Queryable,
  userId: string,
): Promise<DeviceAllocation | null> {
  if (!isUuid(userId)) return null;
  const { rows } = await db.query<{
    frame_operation_id: string;
    year: number;
    number: number;
    exercise: boolean;
    name: string;
    device_kind: DeviceKind;
    station_id: string | null;
  }>(
    `SELECT a.frame_operation_id, f.year, f.number, f.exercise, f.name,
            u.device_kind, a.station_id
       FROM device_allocations a
       JOIN frame_operations f ON f.id = a.frame_operation_id
       JOIN users u ON u.id = a.user_id
      WHERE a.user_id = $1 AND a.ended_at IS NULL AND f.status <> 'closed'
        AND u.role = 'funktion' AND u.deactivated_at IS NULL`,
    [userId],
  );
  const row = rows[0];
  return row
    ? {
        frameOperationId: row.frame_operation_id,
        frameOperationNumber: frameOperationNumber(
          row.year,
          row.number,
          row.exercise,
        ),
        frameOperationName: row.name,
        kind: row.device_kind,
        stationId: row.station_id,
      }
    : null;
}

/** Ein Gerät, wie die Einteilung es zeigt. */
export interface DeviceView {
  userId: string;
  name: string;
  kind: DeviceKind;
  /** Bei einem anderen, noch offenen Rahmeneinsatz zugeteilt: seine Nummer. */
  elsewhere: string | null;
  /** UHS-Tablet hier: die UHS, der es zugeteilt ist. */
  stationName: string | null;
}

/**
 * Die Geräte eines Rahmeneinsatzes und die, die sich ihm zuteilen lassen
 * (aktive Funktionskonten der heute angebotenen Arten, die nicht schon hier
 * sind), nach Name.
 */
export async function devicesFor(
  db: Queryable,
  frameOperationId: string,
): Promise<{ allocated: DeviceView[]; available: DeviceView[] }> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<{
    id: string;
    username: string;
    device_kind: DeviceKind;
    frame_operation_id: string | null;
    year: number | null;
    number: number | null;
    exercise: boolean | null;
    station_name: string | null;
  }>(
    `SELECT u.id, u.username, u.device_kind, f.id AS frame_operation_id,
            f.year, f.number, f.exercise, s.name AS station_name
       FROM users u
       LEFT JOIN device_allocations a
              ON a.user_id = u.id AND a.ended_at IS NULL
       LEFT JOIN frame_operations f
              ON f.id = a.frame_operation_id AND f.status <> 'closed'
       LEFT JOIN stations s ON s.id = a.station_id
      WHERE u.role = 'funktion' AND u.deactivated_at IS NULL
        AND u.device_kind = ANY($1)
      ORDER BY lower(u.username)`,
    [DEVICE_KINDS],
  );
  const allocated: DeviceView[] = [];
  const available: DeviceView[] = [];
  for (const row of rows) {
    const here = row.frame_operation_id === frameOperationId;
    const elsewhere =
      !here && row.year !== null && row.number !== null
        ? frameOperationNumber(row.year, row.number, row.exercise ?? false)
        : null;
    const view = {
      userId: row.id,
      name: row.username,
      kind: row.device_kind,
      elsewhere,
      stationName: here ? row.station_name : null,
    };
    (here ? allocated : available).push(view);
  }
  return { allocated, available };
}

/**
 * Teilt ein Gerät dem Rahmeneinsatz zu, ein UHS- bzw. BR-Tablet dabei einer
 * seiner Stellen (`stationId`). War es einem anderen Rahmeneinsatz zugeteilt, endet die
 * Zuteilung dort; dessen ID kommt zurück, damit auch er davon erfährt.
 */
export async function allocateDevice(
  db: Db,
  frameOperationId: string,
  userId: unknown,
  actor: string,
  stationId: unknown = null,
): Promise<{ previous: string | null }> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  return db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    const device = await lockDevice(tx, userId);
    const station = await stationFor(
      tx,
      frameOperationId,
      device.kind,
      stationId,
    );
    const label = `${deviceKindLabel(device.kind)} „${device.name}“`;
    const { rows: open } = await tx.query<{
      id: string;
      frame_operation_id: string;
      station_id: string | null;
      status: string;
    }>(
      `SELECT a.id, a.frame_operation_id, a.station_id, f.status
         FROM device_allocations a
         JOIN frame_operations f ON f.id = a.frame_operation_id
        WHERE a.user_id = $1 AND a.ended_at IS NULL`,
      [userId],
    );
    const before = open[0];
    const same = before?.frame_operation_id === frameOperationId;
    if (same && before.station_id === (station?.id ?? null)) {
      return { previous: null };
    }
    let previous: string | null = null;
    if (same) {
      await endRow(tx, before.id, actor);
    } else if (before) {
      await endRow(tx, before.id, actor);
      if (before.status !== "closed") {
        previous = before.frame_operation_id;
        await appendLogEntry(tx, {
          frameOperationId: previous,
          kind: "einteilung-beendet",
          actor,
          text: `${label} einem anderen Rahmeneinsatz zugeteilt`,
        });
      }
    }
    await tx.query(
      `INSERT INTO device_allocations
         (id, frame_operation_id, user_id, station_id, started_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), frameOperationId, userId, station?.id ?? null, actor],
    );
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "helfer-eingeteilt",
      actor,
      text: station
        ? `${label} ${STATION_PLACES[device.kind]} „${station.name}“ zugeteilt`
        : `${label} zugeteilt`,
    });
    return { previous };
  });
}

/** Beendet die Zuteilung eines Geräts an den Rahmeneinsatz. */
export async function endDeviceAllocation(
  db: Db,
  frameOperationId: string,
  userId: unknown,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    const device = await lockDevice(tx, userId);
    const { rows } = await tx.query<{ id: string }>(
      `SELECT id FROM device_allocations
        WHERE user_id = $1 AND frame_operation_id = $2 AND ended_at IS NULL`,
      [userId, frameOperationId],
    );
    if (!rows[0]) {
      throw new ValidationError("Das Gerät ist hier nicht zugeteilt.");
    }
    await endRow(tx, rows[0].id, actor);
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "einteilung-beendet",
      actor,
      text: `Zuteilung ${deviceKindLabel(device.kind)} „${device.name}“ beendet`,
    });
  });
}

async function lockDevice(
  tx: Queryable,
  userId: string,
): Promise<{ name: string; kind: DeviceKind }> {
  const { rows } = await tx.query<{
    username: string;
    device_kind: DeviceKind;
  }>(
    `SELECT username, device_kind FROM users
      WHERE id = $1 AND role = 'funktion' AND deactivated_at IS NULL
      FOR UPDATE`,
    [userId],
  );
  if (!rows[0]) throw new ValidationError("Gerät nicht gefunden.");
  return { name: rows[0].username, kind: rows[0].device_kind };
}

/** „der UHS“ bzw. „dem Bereitstellungsraum“: wem ein Gerät zugeteilt wird. */
const STATION_PLACES: Record<DeviceKind, string> = {
  anzeige: "",
  uhs: "der UHS",
  bereitstellungsraum: "dem Bereitstellungsraum",
};

const STATION_MISSING: Record<"uhs" | "bereitstellungsraum", string> = {
  uhs: "Ein UHS-Tablet braucht seine UHS.",
  bereitstellungsraum: "Ein BR-Tablet braucht seinen Bereitstellungsraum.",
};

const STATION_UNKNOWN: Record<"uhs" | "bereitstellungsraum", string> = {
  uhs: "Diese UHS gibt es im Rahmeneinsatz nicht.",
  bereitstellungsraum:
    "Diesen Bereitstellungsraum gibt es im Rahmeneinsatz nicht.",
};

/**
 * Die Stelle `stationId` dieses Rahmeneinsatzes, an der ein Gerät dieser
 * Art arbeitet (UHS bzw. Bereitstellungsraum); eine Anzeige hat keine.
 */
async function stationFor(
  tx: Queryable,
  frameOperationId: string,
  kind: DeviceKind,
  stationId: unknown,
): Promise<{ id: string; name: string } | null> {
  const stationKind = stationKindOf(kind);
  if (!stationKind) return null;
  if (stationId === null || stationId === undefined) {
    throw new ValidationError(STATION_MISSING[stationKind]);
  }
  assertUuid(stationId);
  const { rows } = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM stations
      WHERE id = $1 AND frame_operation_id = $2 AND kind = $3`,
    [stationId, frameOperationId, stationKind],
  );
  if (!rows[0]) throw new ValidationError(STATION_UNKNOWN[stationKind]);
  return rows[0];
}

/**
 * Beendet eine Zuteilung. Ein UHS-Tablet ist danach gesperrt: Wer es
 * wieder zugeteilt bekommt, entsperrt es neu.
 */
async function endRow(tx: Queryable, id: string, actor: string) {
  const { rows } = await tx.query<{ user_id: string }>(
    `UPDATE device_allocations SET ended_at = clock_timestamp(), ended_by = $2
      WHERE id = $1 RETURNING user_id`,
    [id, actor],
  );
  await tx.query(
    `UPDATE patient_devices
        SET unlocked_until = NULL, operator = NULL, operator_user_id = NULL
      WHERE user_id = $1`,
    [rows[0].user_id],
  );
}

/** Die Art des Funktionskontos `userId`, sonst null. */
export async function deviceKindOf(
  db: Queryable,
  userId: string,
): Promise<DeviceKind | null> {
  if (!isUuid(userId)) return null;
  const { rows } = await db.query<{ device_kind: DeviceKind | null }>(
    "SELECT device_kind FROM users WHERE id = $1 AND role = 'funktion'",
    [userId],
  );
  return rows[0]?.device_kind ?? null;
}

/** Ob gerade ein UHS-Tablet in der UHS `stationId` arbeitet. */
export async function uhsHasTablet(
  db: Queryable,
  stationId: string,
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM device_allocations a
       JOIN users u ON u.id = a.user_id
      WHERE a.station_id = $1 AND a.ended_at IS NULL
        AND u.role = 'funktion' AND u.device_kind = 'uhs'
        AND u.deactivated_at IS NULL`,
    [stationId],
  );
  return rows.length > 0;
}
