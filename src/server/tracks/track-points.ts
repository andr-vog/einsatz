import type { Queryable } from "@/server/db/db";
import { assertUuid } from "@/server/validation";
import { isTrackStep, type Track, type TrackPoint } from "@/tracks/track";

/** Eine frische Position eines Kartenzeichens, wie Traccar sie geliefert hat. */
export interface SymbolPosition {
  frameOperationId: string;
  mapSymbolId: string;
  traccarDeviceId: number;
  label: string;
  lat: number;
  lng: number;
  at: Date;
}

interface PointRow {
  map_symbol_id: string;
  traccar_device_id: number;
  label: string;
  lat: number;
  lng: number;
  fix_time: Date;
}

const toPoint = (row: PointRow): TrackPoint => ({
  lat: row.lat,
  lng: row.lng,
  at: new Date(row.fix_time),
});

/**
 * Hält Positionen als Punkte der Fahrzeugspur fest: je Kartenzeichen nur, wenn
 * sie mindestens 25 m vom letzten Punkt entfernt oder 5 Minuten jünger sind.
 */
export async function recordTrackPoints(
  tx: Queryable,
  positions: SymbolPosition[],
): Promise<void> {
  if (positions.length === 0) return;
  const { rows } = await tx.query<PointRow>(
    `SELECT DISTINCT ON (map_symbol_id) map_symbol_id, traccar_device_id, label,
            lat, lng, fix_time
       FROM track_points
      WHERE map_symbol_id = ANY ($1::uuid[])
      ORDER BY map_symbol_id, fix_time DESC`,
    [positions.map((p) => p.mapSymbolId)],
  );
  const last = new Map(rows.map((r) => [r.map_symbol_id, toPoint(r)]));
  const steps = positions.filter((p) =>
    isTrackStep(last.get(p.mapSymbolId), p),
  );
  if (steps.length === 0) return;
  await tx.query(
    `INSERT INTO track_points
       (frame_operation_id, map_symbol_id, traccar_device_id, label, lat, lng, fix_time)
     SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::int[], $4::text[],
                          $5::float8[], $6::float8[], $7::timestamptz[])`,
    [
      steps.map((p) => p.frameOperationId),
      steps.map((p) => p.mapSymbolId),
      steps.map((p) => p.traccarDeviceId),
      steps.map((p) => p.label),
      steps.map((p) => p.lat),
      steps.map((p) => p.lng),
      steps.map((p) => p.at.toISOString()),
    ],
  );
}

/**
 * Die Fahrzeugspuren eines Rahmeneinsatzes, je Kartenzeichen eine, nach
 * Bezeichnung sortiert.
 */
export async function listTracks(
  db: Queryable,
  frameOperationId: string,
): Promise<Track[]> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<PointRow>(
    `SELECT map_symbol_id, traccar_device_id, label, lat, lng, fix_time
       FROM track_points
      WHERE frame_operation_id = $1
      ORDER BY map_symbol_id, fix_time, id`,
    [frameOperationId],
  );
  const tracks = new Map<string, Track>();
  for (const row of rows) {
    let track = tracks.get(row.map_symbol_id);
    if (!track) {
      track = {
        mapSymbolId: row.map_symbol_id,
        traccarDeviceId: row.traccar_device_id,
        label: row.label,
        points: [],
      };
      tracks.set(row.map_symbol_id, track);
    }
    track.label = row.label;
    track.traccarDeviceId = row.traccar_device_id;
    track.points.push(toPoint(row));
  }
  return [...tracks.values()].sort((a, b) =>
    a.label.localeCompare(b.label, "de", { numeric: true }),
  );
}
