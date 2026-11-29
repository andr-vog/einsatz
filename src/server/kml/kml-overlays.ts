import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";
import {
  assertBoolean,
  assertUuid,
  trimmedName,
  ValidationError,
} from "@/server/validation";

export type KmlSourceType = "file" | "url";

export interface KmlOverlay {
  id: string;
  frameOperationId: string;
  sourceType: KmlSourceType;
  sourceUrl: string | null;
  name: string;
  content: string;
  visible: boolean;
}

interface KmlRow {
  id: string;
  frame_operation_id: string;
  source_type: KmlSourceType;
  source_url: string | null;
  name: string;
  content: string;
  visible: boolean;
}

const toOverlay = (row: KmlRow): KmlOverlay => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  sourceType: row.source_type,
  sourceUrl: row.source_url,
  name: row.name,
  content: row.content,
  visible: row.visible,
});

const COLUMNS =
  "id, frame_operation_id, source_type, source_url, name, content, visible";

/**
 * Legt eine KML-Ebene an. `name` ist der Name, wie ihn der Nutzer gegeben hat;
 * ohne Namen heißt die Ebene wie ihre Adresse bzw. „KML-Datei“.
 */
export async function createKmlOverlay(
  db: Queryable,
  input: {
    frameOperationId: string;
    sourceType: KmlSourceType;
    sourceUrl: string | null;
    name: unknown;
    content: string;
  },
): Promise<KmlOverlay> {
  assertUuid(input.frameOperationId);
  const name = trimmedName(input.name) || (input.sourceUrl ?? "KML-Datei");
  const { rows } = await db.query<KmlRow>(
    `INSERT INTO kml_overlays (id, frame_operation_id, source_type, source_url, name, content)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      input.sourceType,
      input.sourceUrl,
      name,
      input.content,
    ],
  );
  return toOverlay(rows[0]);
}

export async function listKmlOverlays(
  db: Queryable,
  frameOperationId: string,
): Promise<KmlOverlay[]> {
  const { rows } = await db.query<KmlRow>(
    `SELECT ${COLUMNS} FROM kml_overlays WHERE frame_operation_id = $1 ORDER BY created_at ASC`,
    [frameOperationId],
  );
  return rows.map(toOverlay);
}

export async function setKmlVisibility(
  db: Queryable,
  frameOperationId: string,
  id: string,
  visible: boolean,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  assertBoolean(visible, "Die Sichtbarkeit");
  const { rows } = await db.query(
    "UPDATE kml_overlays SET visible = $3 WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id, visible],
  );
  assertFound(rows);
}

export async function updateKmlContent(
  db: Queryable,
  frameOperationId: string,
  id: string,
  content: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  const { rows } = await db.query(
    "UPDATE kml_overlays SET content = $3 WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id, content],
  );
  assertFound(rows);
}

export async function deleteKmlOverlay(
  db: Queryable,
  frameOperationId: string,
  id: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  const { rows } = await db.query(
    "DELETE FROM kml_overlays WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id],
  );
  assertFound(rows);
}

/**
 * Lädt ein URL-Overlay neu: holt (nur bei URL-Quelle) den Inhalt erneut über
 * `fetcher` und ersetzt den zwischengespeicherten Inhalt. Datei-Quellen können
 * nicht neu geladen werden.
 */
export async function reloadKmlOverlay(
  db: Queryable,
  frameOperationId: string,
  id: string,
  fetcher: (url: string) => Promise<string>,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  const overlay = await getKmlOverlay(db, frameOperationId, id);
  if (!overlay) throw new ValidationError(NOT_FOUND);
  if (overlay.sourceType !== "url" || !overlay.sourceUrl) {
    throw new ValidationError("Nur URL-Quellen können neu geladen werden.");
  }
  await updateKmlContent(
    db,
    frameOperationId,
    id,
    await fetcher(overlay.sourceUrl),
  );
}

async function getKmlOverlay(
  db: Queryable,
  frameOperationId: string,
  id: string,
): Promise<KmlOverlay | null> {
  const { rows } = await db.query<KmlRow>(
    `SELECT ${COLUMNS} FROM kml_overlays WHERE frame_operation_id = $1 AND id = $2`,
    [frameOperationId, id],
  );
  return rows[0] ? toOverlay(rows[0]) : null;
}

const NOT_FOUND = "KML-Overlay nicht gefunden.";

/** Keine KML-Ebene dieser ID im genannten Rahmeneinsatz – nie dort gewesen oder schon gelöscht. */
function assertFound(rows: unknown[]): void {
  if (rows.length === 0) throw new ValidationError(NOT_FOUND);
}
