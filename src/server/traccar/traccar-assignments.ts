import type { SymbolComposition } from "@/map/composition";
import type { Db, Queryable } from "@/server/db/db";
import { assertFound } from "@/server/mapsymbols/map-symbols";
import { appendLogEntry } from "@/server/operationlog/operation-log";
import {
  assertText,
  assertUuid,
  isValidLatLng,
  ValidationError,
} from "@/server/validation";

export interface TraccarDeviceRef {
  id: number;
  name: string;
}

/** Eine Position aus Traccar; `fixTime` ist die Zeit der GPS-Messung. */
export interface TraccarPosition {
  deviceId: number;
  lat: number;
  lng: number;
  fixTime: Date;
}

const MAX_DEVICE_NAME_LENGTH = 200;

const isDeviceId = (id: unknown): id is number =>
  typeof id === "number" && Number.isSafeInteger(id) && id > 0;

const symbolName = (composition: SymbolComposition) =>
  composition.text?.trim() || "Ohne Bezeichnung";

interface AssignedRow {
  composition: SymbolComposition;
  traccar_device_id: number | null;
}

async function lockSymbol(
  tx: Queryable,
  operationId: string,
  id: string,
): Promise<AssignedRow> {
  const { rows } = await tx.query<AssignedRow>(
    `SELECT composition, traccar_device_id FROM map_symbols
      WHERE operation_id = $1 AND id = $2 FOR UPDATE`,
    [operationId, id],
  );
  assertFound(rows);
  return rows[0];
}

/**
 * Lässt ein Kartenzeichen einem Traccar-Gerät folgen und hält das im
 * technischen Einsatzprotokoll fest. Ein Gerätelink des Kartenzeichens wird
 * ungültig: Es hat genau eine Positionsquelle. Bis zur ersten Position aus
 * Traccar bleibt es, wo es ist.
 */
export async function assignTraccarDevice(
  db: Db,
  operationId: string,
  id: string,
  device: TraccarDeviceRef,
  actor: string,
): Promise<void> {
  assertUuid(operationId);
  assertUuid(id);
  if (!isDeviceId(device.id)) {
    throw new ValidationError("Ungültiges Traccar-Gerät.");
  }
  assertText(device.name, "Der Gerätename", MAX_DEVICE_NAME_LENGTH);
  await db.transaction(async (tx) => {
    const symbol = await lockSymbol(tx, operationId, id);
    if (symbol.traccar_device_id === device.id) return;
    const { rows: holders } = await tx.query<AssignedRow>(
      `SELECT composition, traccar_device_id FROM map_symbols
        WHERE operation_id = $1 AND traccar_device_id = $2`,
      [operationId, device.id],
    );
    if (holders[0]) {
      throw new ValidationError(
        `Das Traccar-Gerät ist schon dem Kartenzeichen „${symbolName(holders[0].composition)}“ zugeordnet.`,
      );
    }
    if (symbol.traccar_device_id !== null) {
      await logReleased(tx, operationId, symbol, actor);
    }
    await tx.query(
      `UPDATE map_symbols
          SET traccar_device_id = $3, device_link_token = NULL,
              position_source = 'manual', reported_at = NULL
        WHERE operation_id = $1 AND id = $2`,
      [operationId, id, device.id],
    );
    await appendLogEntry(tx, {
      operationId,
      kind: "traccar-zugeordnet",
      actor,
      text: `Traccar-Gerät „${device.name}“ (ID ${device.id}) dem Kartenzeichen „${symbolName(symbol.composition)}“ zugeordnet`,
    });
  });
}

/**
 * Löst die Zuordnung eines Kartenzeichens zu seinem Traccar-Gerät; es bleibt
 * an der zuletzt gemeldeten Position, manuell verortet.
 */
export async function unassignTraccarDevice(
  db: Db,
  operationId: string,
  id: string,
  actor: string,
): Promise<void> {
  assertUuid(operationId);
  assertUuid(id);
  await db.transaction(async (tx) => {
    const symbol = await lockSymbol(tx, operationId, id);
    if (symbol.traccar_device_id === null) return;
    await tx.query(
      `UPDATE map_symbols SET traccar_device_id = NULL, position_source = 'manual'
        WHERE operation_id = $1 AND id = $2`,
      [operationId, id],
    );
    await logReleased(tx, operationId, symbol, actor);
  });
}

function logReleased(
  tx: Queryable,
  operationId: string,
  symbol: AssignedRow,
  actor: string,
) {
  return appendLogEntry(tx, {
    operationId,
    kind: "traccar-gelöst",
    actor,
    text: `Traccar-Gerät (ID ${symbol.traccar_device_id}) vom Kartenzeichen „${symbolName(symbol.composition)}“ gelöst`,
  });
}

/**
 * Übernimmt Positionen aus Traccar für alle Kartenzeichen laufender Einsätze,
 * die dem jeweiligen Gerät folgen. Je Gerät zählt die jüngste Messung; eine,
 * die nicht jünger ist als die gespeicherte, ändert nichts. Liefert die
 * Einsätze, in denen sich etwas bewegt hat.
 */
export async function applyTraccarPositions(
  db: Queryable,
  positions: TraccarPosition[],
): Promise<string[]> {
  const newest = new Map<number, TraccarPosition>();
  for (const p of positions) {
    if (!isDeviceId(p.deviceId) || !isValidLatLng(p.lat, p.lng)) continue;
    if (Number.isNaN(p.fixTime.getTime())) continue;
    const known = newest.get(p.deviceId);
    if (!known || known.fixTime < p.fixTime) newest.set(p.deviceId, p);
  }
  if (newest.size === 0) return [];
  const latest = [...newest.values()];
  const { rows } = await db.query<{ operation_id: string }>(
    `UPDATE map_symbols AS ms
        SET lat = p.lat, lng = p.lng, position_source = 'traccar', reported_at = p.fix_time
       FROM unnest($1::int[], $2::float8[], $3::float8[], $4::timestamptz[])
              AS p (device_id, lat, lng, fix_time),
            operations AS o
      WHERE ms.traccar_device_id = p.device_id
        AND o.id = ms.operation_id AND o.status = 'active'
        AND (ms.reported_at IS NULL OR ms.reported_at < p.fix_time)
      RETURNING ms.operation_id`,
    [
      latest.map((p) => p.deviceId),
      latest.map((p) => p.lat),
      latest.map((p) => p.lng),
      latest.map((p) => p.fixTime.toISOString()),
    ],
  );
  return [...new Set(rows.map((r) => r.operation_id))];
}
