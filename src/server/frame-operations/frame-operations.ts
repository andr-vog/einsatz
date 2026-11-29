import { randomUUID } from "node:crypto";
import { MAX_TILE_ZOOM, type MapView } from "@/map/view";
import type { Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import {
  assertLatLng,
  assertObject,
  assertUuid,
  ValidationError,
} from "@/server/validation";

export type FrameOperationStatus = "active" | "closed";

export interface FrameOperation {
  id: string;
  name: string;
  description: string | null;
  status: FrameOperationStatus;
  startedAt: Date;
  defaultView: MapView | null;
}

interface FrameOperationRow {
  id: string;
  name: string;
  description: string | null;
  status: FrameOperationStatus;
  started_at: string | Date;
  default_view: MapView | null;
}

const toFrameOperation = (row: FrameOperationRow): FrameOperation => ({
  id: row.id,
  name: row.name,
  description: row.description,
  status: row.status,
  startedAt: new Date(row.started_at),
  defaultView: row.default_view,
});

const COLUMNS = "id, name, description, status, started_at, default_view";

export async function insertFrameOperation(
  db: Queryable,
  input: {
    name: string;
    description: string | null;
    defaultView?: MapView | null;
  },
): Promise<FrameOperation> {
  const { rows } = await db.query<FrameOperationRow>(
    `INSERT INTO frame_operations (id, name, description, default_view)
     VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.name,
      input.description,
      input.defaultView ? JSON.stringify(input.defaultView) : null,
    ],
  );
  return toFrameOperation(rows[0]);
}

export async function getFrameOperation(
  db: Queryable,
  id: string,
): Promise<FrameOperation | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<FrameOperationRow>(
    `SELECT ${COLUMNS} FROM frame_operations WHERE id = $1`,
    [id],
  );
  return rows[0] ? toFrameOperation(rows[0]) : null;
}

/**
 * Prüft, bevor etwas Teures für den Rahmeneinsatz geschieht (Upload, Abruf), dass es
 * ihn noch gibt.
 */
export async function requireFrameOperation(
  db: Queryable,
  id: string,
): Promise<FrameOperation> {
  assertUuid(id);
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation)
    throw new ValidationError("Der Rahmeneinsatz existiert nicht mehr.");
  return frameOperation;
}

export async function listFrameOperations(
  db: Queryable,
): Promise<FrameOperation[]> {
  const { rows } = await db.query<FrameOperationRow>(
    `SELECT ${COLUMNS} FROM frame_operations ORDER BY started_at DESC`,
  );
  return rows.map(toFrameOperation);
}

/**
 * Prüft an der Action-Grenze einen Kartenausschnitt: gültige Koordinaten und
 * eine endliche Zoomstufe im Bereich `0..MAX_TILE_ZOOM` (an das `maxZoom` des
 * Tile-Layers gebunden).
 */
export function assertMapView(view: MapView): void {
  assertObject(view, "Der Kartenausschnitt ist ungültig.");
  assertLatLng(view.lat, view.lng);
  if (
    !Number.isFinite(view.zoom) ||
    view.zoom < 0 ||
    view.zoom > MAX_TILE_ZOOM
  ) {
    throw new ValidationError("Ungültige Zoomstufe.");
  }
}

/** Setzt den serverseitigen Standard-Kartenausschnitt eines Rahmeneinsatzes. */
export async function setDefaultView(
  db: Queryable,
  id: string,
  view: MapView,
): Promise<void> {
  assertUuid(id);
  assertMapView(view);
  const { lat, lng, zoom } = view;
  await db.query(
    "UPDATE frame_operations SET default_view = $2 WHERE id = $1",
    [id, JSON.stringify({ lat, lng, zoom })],
  );
}

/**
 * Sperrt die Rahmeneinsatz-Zeile (`FOR UPDATE`) innerhalb einer Transaktion, damit
 * parallele Anhänge bzw. Statusübergänge nicht dieselbe ETB-Nummer oder
 * denselben Meilenstein doppelt vergeben. Nur innerhalb einer Transaktion
 * aufrufen. Wirft, wenn es den Rahmeneinsatz nicht mehr gibt.
 */
export async function lockFrameOperation(
  tx: Queryable,
  id: string,
): Promise<void> {
  const { rows } = await tx.query(
    "SELECT id FROM frame_operations WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!rows[0])
    throw new ValidationError("Der Rahmeneinsatz existiert nicht mehr.");
}

/**
 * Sperrt einen aktiven Rahmeneinsatz für eine Änderung (`FOR UPDATE`); einen
 * abgeschlossenen oder unbekannten weist sie ab. Nur in einer Transaktion.
 */
export async function lockOpenFrameOperation(
  tx: Queryable,
  frameOperationId: string,
): Promise<void> {
  const { rows } = await tx.query<{ status: string }>(
    "SELECT status FROM frame_operations WHERE id = $1 FOR UPDATE",
    [frameOperationId],
  );
  if (!rows[0]) throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  if (rows[0].status !== "active") {
    throw new ValidationError("Der Rahmeneinsatz ist abgeschlossen.");
  }
}

export async function setFrameOperationStatus(
  db: Queryable,
  id: string,
  status: FrameOperationStatus,
): Promise<void> {
  await db.query("UPDATE frame_operations SET status = $2 WHERE id = $1", [
    id,
    status,
  ]);
}
