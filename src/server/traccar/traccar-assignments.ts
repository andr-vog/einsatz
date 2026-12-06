import type { SymbolComposition } from "@/map/composition";
import { STALE_AFTER_MS } from "@/map/staleness";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { assertFound, symbolName } from "@/server/mapsymbols/map-symbols";
import { recordTrackPoints } from "@/server/tracks/track-points";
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

interface AssignedRow {
  composition: SymbolComposition;
  traccar_device_id: number | null;
}

async function lockSymbol(
  tx: Queryable,
  frameOperationId: string,
  id: string,
): Promise<AssignedRow> {
  const { rows } = await tx.query<AssignedRow>(
    `SELECT composition, traccar_device_id FROM map_symbols
      WHERE frame_operation_id = $1 AND id = $2 FOR UPDATE`,
    [frameOperationId, id],
  );
  assertFound(rows);
  return rows[0];
}

/**
 * Lässt ein Kartenzeichen einem Traccar-Gerät folgen und hält das im
 * technischen Einsatzprotokoll fest. Bis zur ersten Position aus Traccar
 * bleibt es, wo es ist.
 */
export async function assignTraccarDevice(
  db: Db,
  frameOperationId: string,
  id: string,
  device: TraccarDeviceRef,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  if (!isDeviceId(device.id)) {
    throw new ValidationError("Ungültiges Traccar-Gerät.");
  }
  assertText(device.name, "Der Gerätename", MAX_DEVICE_NAME_LENGTH);
  await db.transaction(async (tx) => {
    const symbol = await lockSymbol(tx, frameOperationId, id);
    if (symbol.traccar_device_id === device.id) return;
    const { rows: holders } = await tx.query<AssignedRow>(
      `SELECT composition, traccar_device_id FROM map_symbols
        WHERE frame_operation_id = $1 AND traccar_device_id = $2`,
      [frameOperationId, device.id],
    );
    if (holders[0]) {
      throw new ValidationError(
        `Das Traccar-Gerät ist schon dem Kartenzeichen „${symbolName(holders[0].composition)}“ zugeordnet.`,
      );
    }
    if (symbol.traccar_device_id !== null) {
      await logReleased(tx, frameOperationId, symbol, actor);
    }
    await tx.query(
      `UPDATE map_symbols
          SET traccar_device_id = $3, position_source = 'manual', reported_at = NULL,
              tracker_stale = false
        WHERE frame_operation_id = $1 AND id = $2`,
      [frameOperationId, id, device.id],
    );
    await appendLogEntry(tx, {
      frameOperationId,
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
  frameOperationId: string,
  id: string,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  await db.transaction(async (tx) => {
    const symbol = await lockSymbol(tx, frameOperationId, id);
    if (symbol.traccar_device_id === null) return;
    await tx.query(
      `UPDATE map_symbols
          SET traccar_device_id = NULL, position_source = 'manual', tracker_stale = false
        WHERE frame_operation_id = $1 AND id = $2`,
      [frameOperationId, id],
    );
    await logReleased(tx, frameOperationId, symbol, actor);
  });
}

function logReleased(
  tx: Queryable,
  frameOperationId: string,
  symbol: AssignedRow,
  actor: string,
) {
  return appendLogEntry(tx, {
    frameOperationId,
    kind: "traccar-gelöst",
    actor,
    text: `Traccar-Gerät (ID ${symbol.traccar_device_id}) vom Kartenzeichen „${symbolName(symbol.composition)}“ gelöst`,
  });
}

const berlinDateTime = (time: Date) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "short",
  }).format(time);

interface TrackerRow {
  frame_operation_id: string;
  composition: SymbolComposition;
  traccar_device_id: number;
  reported_at: string | Date;
}

const trackerName = (row: TrackerRow) =>
  `Tracker von „${symbolName(row.composition)}“ (Traccar-Gerät ID ${row.traccar_device_id})`;

/**
 * Hält im technischen Einsatzprotokoll fest, wenn ein Kartenzeichen laufender
 * (aktiver oder vorbereiteter) Rahmeneinsätze seit mehr als 3 Minuten keine Position von seinem Traccar-Gerät
 * bekommen hat; je Wechsel einmal. Liefert die betroffenen Rahmeneinsätze.
 */
export async function markStaleTrackers(
  db: Db,
  now: Date = new Date(),
): Promise<string[]> {
  // Eine Transaktion: Flag und Protokolleintrag gelten zusammen oder gar nicht.
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<TrackerRow>(
      `UPDATE map_symbols AS ms SET tracker_stale = true
       FROM frame_operations AS o
      WHERE o.id = ms.frame_operation_id AND o.status <> 'closed'
        AND ms.traccar_device_id IS NOT NULL
        AND ms.position_source = 'traccar'
        AND NOT ms.tracker_stale
        AND ms.reported_at < $1
      RETURNING ms.frame_operation_id, ms.composition, ms.traccar_device_id, ms.reported_at`,
      [new Date(now.getTime() - STALE_AFTER_MS).toISOString()],
    );
    for (const row of rows) {
      await appendLogEntry(tx, {
        frameOperationId: row.frame_operation_id,
        kind: "traccar-veraltet",
        actor: null,
        text: `${trackerName(row)} veraltet, letzte Position ${berlinDateTime(new Date(row.reported_at))}`,
      });
    }
    return [...new Set(rows.map((r) => r.frame_operation_id))];
  });
}

/**
 * Übernimmt Positionen aus Traccar für alle Kartenzeichen laufender Rahmeneinsätze,
 * die dem jeweiligen Gerät folgen. Je Gerät zählt die jüngste Messung; eine,
 * die nicht jünger ist als die gespeicherte, ändert nichts. War ein Zeichen
 * veraltet und ist die neue Messung frisch, hält das technische
 * Einsatzprotokoll fest, dass es wieder live ist. Jede übernommene Position
 * kann ein Punkt der Fahrzeugspur werden. Liefert die Rahmeneinsätze, in
 * denen sich etwas bewegt hat.
 */
export async function applyTraccarPositions(
  db: Db,
  positions: TraccarPosition[],
  now: Date = new Date(),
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
  // Eine Transaktion: Position und Protokolleintrag gelten zusammen oder gar nicht.
  return db.transaction(async (tx) => {
    // `before` ist dieselbe Zeile im Stand vor dem UPDATE; so zeigt RETURNING,
    // welches Zeichen gerade aufgehört hat, veraltet zu sein.
    const { rows } = await tx.query<
      TrackerRow & {
        id: string;
        lat: number;
        lng: number;
        call_sign: string | null;
        live_again: boolean;
      }
    >(
      `UPDATE map_symbols AS ms
        SET lat = p.lat, lng = p.lng, position_source = 'traccar', reported_at = p.fix_time,
            tracker_stale = ms.tracker_stale AND p.fix_time < $5
       FROM unnest($1::int[], $2::float8[], $3::float8[], $4::timestamptz[])
              AS p (device_id, lat, lng, fix_time),
            frame_operations AS o,
            map_symbols AS before
      WHERE ms.traccar_device_id = p.device_id
        AND o.id = ms.frame_operation_id AND o.status <> 'closed'
        AND before.id = ms.id
        AND (ms.reported_at IS NULL OR ms.reported_at < p.fix_time)
      RETURNING ms.id, ms.frame_operation_id, ms.composition, ms.traccar_device_id,
                ms.reported_at, ms.lat, ms.lng,
                (SELECT v.call_sign FROM frame_operation_vehicles v
                  WHERE v.map_symbol_id = ms.id AND v.released_at IS NULL
                  LIMIT 1) AS call_sign,
                before.tracker_stale AND NOT ms.tracker_stale AS live_again`,
      [
        latest.map((p) => p.deviceId),
        latest.map((p) => p.lat),
        latest.map((p) => p.lng),
        latest.map((p) => p.fixTime.toISOString()),
        new Date(now.getTime() - STALE_AFTER_MS).toISOString(),
      ],
    );
    for (const row of rows.filter((r) => r.live_again)) {
      await appendLogEntry(tx, {
        frameOperationId: row.frame_operation_id,
        kind: "traccar-live",
        actor: null,
        text: `${trackerName(row)} wieder live`,
      });
    }
    await recordTrackPoints(
      tx,
      rows.map((row) => ({
        frameOperationId: row.frame_operation_id,
        mapSymbolId: row.id,
        traccarDeviceId: row.traccar_device_id,
        // Der Funkrufname des verknüpften Fahrzeugs, auch eines Fremdfahrzeugs.
        label: row.call_sign ?? symbolName(row.composition),
        lat: row.lat,
        lng: row.lng,
        at: new Date(row.reported_at),
      })),
    );
    return [...new Set(rows.map((r) => r.frame_operation_id))];
  });
}
