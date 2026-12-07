import { randomUUID } from "node:crypto";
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

/** Was ein ortsfestes Gerät tut. UHS- und BR-Tablet folgen. */
export type DeviceKind = "anzeige" | "uhs" | "bereitstellungsraum";

/** Die Arten, die sich heute anlegen lassen. */
export const DEVICE_KINDS = ["anzeige"] as const satisfies DeviceKind[];

const DEVICE_KIND_LABELS: Record<DeviceKind, string> = {
  anzeige: "Anzeige",
  uhs: "UHS-Tablet",
  bereitstellungsraum: "BR-Tablet",
};

export const deviceKindLabel = (kind: DeviceKind): string =>
  DEVICE_KIND_LABELS[kind];

export const isDeviceKind = (value: unknown): value is DeviceKind =>
  typeof value === "string" &&
  (DEVICE_KINDS as readonly string[]).includes(value);

/** Wem ein Gerät gerade zugeteilt ist. */
export interface DeviceAllocation {
  frameOperationId: string;
  frameOperationNumber: string;
  frameOperationName: string;
  kind: DeviceKind;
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
  }>(
    `SELECT a.frame_operation_id, f.year, f.number, f.exercise, f.name,
            u.device_kind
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
  }>(
    `SELECT u.id, u.username, u.device_kind, f.id AS frame_operation_id,
            f.year, f.number, f.exercise
       FROM users u
       LEFT JOIN device_allocations a
              ON a.user_id = u.id AND a.ended_at IS NULL
       LEFT JOIN frame_operations f
              ON f.id = a.frame_operation_id AND f.status <> 'closed'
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
    };
    (here ? allocated : available).push(view);
  }
  return { allocated, available };
}

/**
 * Teilt ein Gerät dem Rahmeneinsatz zu. War es einem anderen zugeteilt,
 * endet die Zuteilung dort; dessen ID kommt zurück, damit auch er davon
 * erfährt.
 */
export async function allocateDevice(
  db: Db,
  frameOperationId: string,
  userId: unknown,
  actor: string,
): Promise<{ previous: string | null }> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  return db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    const device = await lockDevice(tx, userId);
    const label = `${deviceKindLabel(device.kind)} „${device.name}“`;
    const { rows: open } = await tx.query<{
      id: string;
      frame_operation_id: string;
      status: string;
    }>(
      `SELECT a.id, a.frame_operation_id, f.status
         FROM device_allocations a
         JOIN frame_operations f ON f.id = a.frame_operation_id
        WHERE a.user_id = $1 AND a.ended_at IS NULL`,
      [userId],
    );
    const before = open[0];
    if (before?.frame_operation_id === frameOperationId) {
      return { previous: null };
    }
    let previous: string | null = null;
    if (before) {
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
      `INSERT INTO device_allocations (id, frame_operation_id, user_id, started_by)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), frameOperationId, userId, actor],
    );
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "helfer-eingeteilt",
      actor,
      text: `${label} zugeteilt`,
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

async function endRow(tx: Queryable, id: string, actor: string) {
  await tx.query(
    `UPDATE device_allocations SET ended_at = clock_timestamp(), ended_by = $2
      WHERE id = $1`,
    [id, actor],
  );
}
