import { randomUUID } from "node:crypto";
import { frameOperationNumber } from "@/frame-operations/frame-operation-number";
import { MAX_TILE_ZOOM, type MapView } from "@/map/view";
import type { Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import {
  assertLatLng,
  assertObject,
  assertUuid,
  ValidationError,
} from "@/server/validation";

/** Rahmeneinsatz (`frame`) oder Einzeleinsatz (`single`, genau ein Einsatz). */
export type FrameOperationKind = "frame" | "single";

/** Vorbereitung (`planned`, ohne ETB), aktiv oder abgeschlossen. */
export type FrameOperationStatus = "planned" | "active" | "closed";

export interface FrameOperation {
  id: string;
  /** Jahr und laufende Nummer, z. B. „2026-014“, bei Übungen „T-2026-003“. */
  number: string;
  /** Übung/Test: eigene Nummernreihe, lässt sich vom Admin löschen. */
  exercise: boolean;
  name: string;
  description: string | null;
  status: FrameOperationStatus;
  kind: FrameOperationKind;
  /** Wann er aus einem Einzeleinsatz erweitert wurde; sonst null. */
  expandedAt: Date | null;
  /** In der Vorbereitung die Anlage, ab „Dienst eröffnen“ die Eröffnung. */
  startedAt: Date;
  /** Der geplante Beginn einer Vorbereitung, falls angegeben. */
  plannedStart: Date | null;
  /** Abgeschlossen, ohne je eröffnet worden zu sein. */
  notConducted: boolean;
  defaultView: MapView | null;
}

interface FrameOperationRow {
  id: string;
  year: number;
  number: number;
  name: string;
  description: string | null;
  status: FrameOperationStatus;
  kind: FrameOperationKind;
  expanded_at: string | Date | null;
  started_at: string | Date;
  planned_start: string | Date | null;
  not_conducted: boolean;
  default_view: MapView | null;
  exercise: boolean;
}

const toFrameOperation = (row: FrameOperationRow): FrameOperation => ({
  id: row.id,
  number: frameOperationNumber(row.year, row.number, row.exercise),
  exercise: row.exercise,
  name: row.name,
  description: row.description,
  status: row.status,
  kind: row.kind,
  expandedAt: row.expanded_at ? new Date(row.expanded_at) : null,
  startedAt: new Date(row.started_at),
  plannedStart: row.planned_start ? new Date(row.planned_start) : null,
  notConducted: row.not_conducted,
  defaultView: row.default_view,
});

const COLUMNS =
  "id, year, number, name, description, status, kind, expanded_at, started_at, planned_start, not_conducted, default_view, exercise";

/** Warum ein Rahmeneinsatz in Vorbereitung keinen ETB-Eintrag annimmt. */
export const FRAME_OPERATION_PLANNED =
  "Der Dienst ist in Vorbereitung; das ETB beginnt mit „Dienst eröffnen“.";

/** Warum sich in einer Vorbereitung kein Einsatz anlegen lässt. */
export const NO_INCIDENTS_WHILE_PLANNED =
  "Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.";

/** Warum ein abgeschlossener Rahmeneinsatz keine Änderung mehr annimmt. */
export const FRAME_OPERATION_CLOSED = "Der Rahmeneinsatz ist abgeschlossen.";

export async function insertFrameOperation(
  db: Queryable,
  input: {
    name: string;
    description: string | null;
    defaultView?: MapView | null;
    status?: "planned" | "active";
    plannedStart?: Date | null;
    kind?: FrameOperationKind;
    /** Übung/Test; steht danach fest. */
    exercise?: boolean;
  },
): Promise<FrameOperation> {
  const { rows } = await db.query<FrameOperationRow>(
    `INSERT INTO frame_operations
       (id, name, description, default_view, status, planned_start, kind, exercise)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.name,
      input.description,
      input.defaultView ? JSON.stringify(input.defaultView) : null,
      input.status ?? "active",
      input.plannedStart ?? null,
      input.kind ?? "frame",
      input.exercise ?? false,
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

/**
 * Setzt den serverseitigen Standard-Kartenausschnitt eines Rahmeneinsatzes;
 * nicht mehr nach dem Abschluss, auch nicht, wenn der gleichzeitig kommt.
 */
export async function setDefaultView(
  db: Queryable,
  id: string,
  view: MapView,
): Promise<void> {
  assertUuid(id);
  assertMapView(view);
  const { lat, lng, zoom } = view;
  const { rows } = await db.query(
    `UPDATE frame_operations SET default_view = $2
      WHERE id = $1 AND status <> 'closed' RETURNING id`,
    [id, JSON.stringify({ lat, lng, zoom })],
  );
  if (rows.length === 0 && (await frameOperationIsClosed(db, id))) {
    throw new ValidationError(FRAME_OPERATION_CLOSED);
  }
}

/** Ob der Rahmeneinsatz abgeschlossen ist; ein unbekannter ist es nicht. */
export async function frameOperationIsClosed(
  db: Queryable,
  id: string,
): Promise<boolean> {
  const { rows } = await db.query<{ status: string }>(
    "SELECT status FROM frame_operations WHERE id = $1",
    [id],
  );
  return rows[0]?.status === "closed";
}

/**
 * Sperrt die Rahmeneinsatz-Zeile (`FOR UPDATE`) innerhalb einer Transaktion, damit
 * parallele Anhänge bzw. Statusübergänge nicht dieselbe ETB-Nummer oder
 * denselben Meilenstein doppelt vergeben, und liefert den Status unter der
 * Sperre. Nur innerhalb einer Transaktion aufrufen. Wirft, wenn es den
 * Rahmeneinsatz nicht mehr gibt.
 */
export async function lockFrameOperation(
  tx: Queryable,
  id: string,
): Promise<FrameOperationStatus> {
  const { rows } = await tx.query<{ status: FrameOperationStatus }>(
    "SELECT status FROM frame_operations WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!rows[0])
    throw new ValidationError("Der Rahmeneinsatz existiert nicht mehr.");
  return rows[0].status;
}

/**
 * Sperrt die Rahmeneinsatz-Zeile wie {@link lockFrameOperation} und liefert
 * neben dem Status, wann er abgeschlossen wurde (für den Nachtrag nach
 * Abschluss, siehe `appendEntry`).
 */
export async function lockFrameOperationWithClose(
  tx: Queryable,
  id: string,
): Promise<{ status: FrameOperationStatus; closedAt: Date | null }> {
  const { rows } = await tx.query<{
    status: FrameOperationStatus;
    closed_at: Date | string | null;
  }>(
    "SELECT status, closed_at FROM frame_operations WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!rows[0])
    throw new ValidationError("Der Rahmeneinsatz existiert nicht mehr.");
  const { status, closed_at } = rows[0];
  return { status, closedAt: closed_at ? new Date(closed_at) : null };
}

/**
 * Sperrt einen Rahmeneinsatz für einen ETB-Eintrag wie {@link lockFrameOperation};
 * einen in Vorbereitung weist sie ab (sein ETB beginnt erst mit „Dienst
 * eröffnen“), einen abgeschlossenen auch: Sein ETB steht im Archiv.
 */
export async function lockJournalOfFrameOperation(
  tx: Queryable,
  id: string,
): Promise<void> {
  const status = await lockFrameOperation(tx, id);
  if (status === "planned") throw new ValidationError(FRAME_OPERATION_PLANNED);
  if (status === "closed") throw new ValidationError(FRAME_OPERATION_CLOSED);
}

/**
 * Sperrt einen offenen Rahmeneinsatz (in Vorbereitung oder aktiv) für eine
 * Änderung (`FOR UPDATE`) und liefert seinen Status; einen abgeschlossenen
 * oder unbekannten weist sie ab. Nur in einer Transaktion.
 */
export async function lockOpenFrameOperation(
  tx: Queryable,
  frameOperationId: string,
): Promise<"planned" | "active"> {
  const { rows } = await tx.query<{ status: FrameOperationStatus }>(
    "SELECT status FROM frame_operations WHERE id = $1 FOR UPDATE",
    [frameOperationId],
  );
  if (!rows[0]) throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  const { status } = rows[0];
  if (status === "closed") throw new ValidationError(FRAME_OPERATION_CLOSED);
  return status;
}

/**
 * Wie {@link lockOpenFrameOperation}, weist aber auch einen Rahmeneinsatz in
 * Vorbereitung ab, mit `whilePlanned` als Meldung. Nur in einer Transaktion.
 */
export async function lockActiveFrameOperation(
  tx: Queryable,
  frameOperationId: string,
  whilePlanned = FRAME_OPERATION_PLANNED,
): Promise<void> {
  if ((await lockOpenFrameOperation(tx, frameOperationId)) === "planned") {
    throw new ValidationError(whilePlanned);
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

/** Die Art eines Rahmeneinsatzes; wirft, wenn es ihn nicht gibt. */
export async function frameOperationKind(
  db: Queryable,
  id: string,
): Promise<FrameOperationKind> {
  const { rows } = await db.query<{ kind: FrameOperationKind }>(
    "SELECT kind FROM frame_operations WHERE id = $1",
    [id],
  );
  if (!rows[0]) throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  return rows[0].kind;
}
