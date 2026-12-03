import { randomUUID } from "node:crypto";
import type { AreaGeometry, AreaStyle } from "@/map/area";
import type { LatLng } from "@/map/view";
import type { Queryable } from "@/server/db/db";
import {
  assertHexColor,
  assertLatLng,
  assertObject,
  assertOpacity,
  assertRadius,
  assertText,
  assertUuid,
  ValidationError,
} from "@/server/validation";

const MAX_LABEL_LENGTH = 200;

const MIN_AREA_POINTS = { polygon: 3, line: 2 } as const;

const TOO_FEW_POINTS = {
  polygon: `Ein Polygon braucht mindestens ${MIN_AREA_POINTS.polygon} Punkte.`,
  line: `Eine Linie braucht mindestens ${MIN_AREA_POINTS.line} Punkte.`,
};

/** Mehr zeichnet niemand von Hand; die Grenze hält Speicher und Karte klein. */
const MAX_AREA_POINTS = 5000;

/** Größter Kreisradius in Metern. */
const MAX_RADIUS_M = 1_000_000;

const INVALID_GEOMETRY = "Ungültige Bereichsgeometrie.";

/**
 * Prüft eine Bereichsgeometrie, wie sie vom Client kommt: eine der drei
 * Formen, Stützpunkte bzw. Mittelpunkt+Radius mit gültigen Koordinaten, in
 * Grenzen. Liefert sie ohne weitere Felder, die der Client mitgeschickt hat;
 * gespeichert wird nur diese Fassung.
 */
function requireAreaGeometry(geometry: AreaGeometry): AreaGeometry {
  assertObject(geometry, INVALID_GEOMETRY);
  switch (geometry.shape) {
    case "circle":
      assertRadius(geometry.radius);
      if (geometry.radius > MAX_RADIUS_M) {
        throw new ValidationError(
          `Der Radius darf höchstens ${MAX_RADIUS_M / 1000} km betragen.`,
        );
      }
      return {
        shape: "circle",
        center: requirePoint(geometry.center),
        radius: geometry.radius,
      };
    case "polygon":
    case "line":
      return {
        shape: geometry.shape,
        points: requirePoints(geometry.shape, geometry.points),
      };
    default:
      throw new ValidationError("Unbekannte Bereichsform.");
  }
}

function requirePoints(shape: "polygon" | "line", points: unknown): LatLng[] {
  if (!Array.isArray(points)) throw new ValidationError(INVALID_GEOMETRY);
  if (points.length < MIN_AREA_POINTS[shape]) {
    throw new ValidationError(TOO_FEW_POINTS[shape]);
  }
  if (points.length > MAX_AREA_POINTS) {
    throw new ValidationError(
      `Ein Bereich hat höchstens ${MAX_AREA_POINTS} Punkte.`,
    );
  }
  return points.map(requirePoint);
}

function requirePoint(point: unknown): LatLng {
  assertObject(point, "Ungültige Koordinaten.");
  const { lat, lng } = point as { lat: number; lng: number };
  assertLatLng(lat, lng);
  return { lat, lng };
}

/** Prüft Farbe, Deckkraft und Beschriftung eines Bereichs. */
function assertAreaStyle(style: AreaStyle): void {
  assertObject(style, "Ungültige Darstellung des Bereichs.");
  assertHexColor(style.color);
  assertOpacity(style.opacity);
  assertText(style.label, "Die Beschriftung", MAX_LABEL_LENGTH);
}

export interface Area {
  id: string;
  frameOperationId: string;
  geometry: AreaGeometry;
  color: string;
  opacity: number;
  label: string;
}

interface AreaRow {
  id: string;
  frame_operation_id: string;
  geometry: AreaGeometry;
  color: string;
  opacity: number;
  label: string;
}

const toArea = (row: AreaRow): Area => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  geometry: row.geometry,
  color: row.color,
  opacity: row.opacity,
  label: row.label,
});

const COLUMNS = "id, frame_operation_id, geometry, color, opacity, label";

export async function createArea(
  db: Queryable,
  input: { frameOperationId: string; geometry: AreaGeometry } & AreaStyle,
): Promise<Area> {
  assertUuid(input.frameOperationId);
  const geometry = requireAreaGeometry(input.geometry);
  assertAreaStyle(input);
  const { rows } = await db.query<AreaRow>(
    `INSERT INTO areas (id, frame_operation_id, geometry, color, opacity, label)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      JSON.stringify(geometry),
      input.color,
      input.opacity,
      input.label,
    ],
  );
  return toArea(rows[0]);
}

export async function listAreas(
  db: Queryable,
  frameOperationId: string,
): Promise<Area[]> {
  const { rows } = await db.query<AreaRow>(
    `SELECT ${COLUMNS} FROM areas WHERE frame_operation_id = $1 ORDER BY created_at ASC`,
    [frameOperationId],
  );
  return rows.map(toArea);
}

export async function updateAreaStyle(
  db: Queryable,
  frameOperationId: string,
  id: string,
  style: AreaStyle,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  assertAreaStyle(style);
  const { rows } = await db.query(
    "UPDATE areas SET color = $3, opacity = $4, label = $5 WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id, style.color, style.opacity, style.label],
  );
  assertFound(rows);
}

export async function updateAreaGeometry(
  db: Queryable,
  frameOperationId: string,
  id: string,
  geometry: AreaGeometry,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  const checked = requireAreaGeometry(geometry);
  const { rows } = await db.query(
    "UPDATE areas SET geometry = $3 WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id, JSON.stringify(checked)],
  );
  assertFound(rows);
}

export async function deleteArea(
  db: Queryable,
  frameOperationId: string,
  id: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  const { rows } = await db.query(
    "DELETE FROM areas WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id],
  );
  assertFound(rows);
}

/** Kein Bereich dieser ID im genannten Rahmeneinsatz – nie dort gewesen oder schon gelöscht. */
function assertFound(rows: unknown[]): void {
  if (rows.length === 0) throw new ValidationError("Bereich nicht gefunden.");
}
