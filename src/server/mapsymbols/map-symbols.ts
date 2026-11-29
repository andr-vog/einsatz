import { randomUUID } from "node:crypto";
import { incidentName } from "@/incidents/incident";
import {
  COMPOSITION_AXES,
  MAX_COMPOSITION_FIELD_LENGTH,
  type SymbolComposition,
} from "@/map/composition";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  assertLatLng,
  assertText,
  assertUuid,
  ValidationError,
} from "@/server/validation";

const COMPOSITION_KEYS: ReadonlySet<string> = new Set(COMPOSITION_AXES);

/**
 * Prüft an der Action-Grenze **nur die Form** einer Zeichen-Komposition: ein
 * Objekt mit ausschließlich bekannten Schlüsseln und String-Werten (mit
 * Längenobergrenze). Bewusst **keine** Prüfung gegen die erlaubten Werte von
 * `@taktische-zeichen/core` – `text`/`symbol` sind frei, und künftige Symbolwerte
 * sollen nicht fälschlich abgelehnt werden.
 */
export function assertComposition(composition: SymbolComposition): void {
  if (
    typeof composition !== "object" ||
    composition === null ||
    Array.isArray(composition)
  ) {
    throw new ValidationError("Ungültige Zeichen-Komposition.");
  }
  for (const [key, value] of Object.entries(composition)) {
    if (!COMPOSITION_KEYS.has(key)) {
      throw new ValidationError("Ungültige Zeichen-Komposition.");
    }
    if (value === undefined) continue; // optionales Feld, nicht gesetzt
    if (key === "text") {
      assertText(value, "Die Bezeichnung", MAX_COMPOSITION_FIELD_LENGTH);
      continue;
    }
    if (
      typeof value !== "string" ||
      value.length > MAX_COMPOSITION_FIELD_LENGTH
    ) {
      throw new ValidationError("Ungültige Zeichen-Komposition.");
    }
  }
}

export type PositionSource = "manual" | "traccar";

export interface MapSymbol {
  id: string;
  frameOperationId: string;
  composition: SymbolComposition;
  lat: number;
  lng: number;
  traccarDeviceId: number | null;
  positionSource: PositionSource;
  reportedAt: Date | null;
}

interface MapSymbolRow {
  id: string;
  frame_operation_id: string;
  composition: SymbolComposition;
  lat: number;
  lng: number;
  traccar_device_id: number | null;
  position_source: PositionSource;
  reported_at: string | Date | null;
}

const toMapSymbol = (row: MapSymbolRow): MapSymbol => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  composition: row.composition,
  lat: row.lat,
  lng: row.lng,
  traccarDeviceId: row.traccar_device_id,
  positionSource: row.position_source,
  reportedAt: row.reported_at ? new Date(row.reported_at) : null,
});

const COLUMNS =
  "id, frame_operation_id, composition, lat, lng, traccar_device_id, position_source, reported_at";

export async function createMapSymbol(
  db: Queryable,
  input: {
    frameOperationId: string;
    composition: SymbolComposition;
    lat: number;
    lng: number;
  },
): Promise<MapSymbol> {
  assertUuid(input.frameOperationId);
  assertLatLng(input.lat, input.lng);
  assertComposition(input.composition);
  const { rows } = await db.query<MapSymbolRow>(
    `INSERT INTO map_symbols (id, frame_operation_id, composition, lat, lng)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      JSON.stringify(input.composition),
      input.lat,
      input.lng,
    ],
  );
  return toMapSymbol(rows[0]);
}

export async function listMapSymbols(
  db: Queryable,
  frameOperationId: string,
): Promise<MapSymbol[]> {
  const { rows } = await db.query<MapSymbolRow>(
    `SELECT ${COLUMNS} FROM map_symbols WHERE frame_operation_id = $1 ORDER BY created_at ASC`,
    [frameOperationId],
  );
  return rows.map(toMapSymbol);
}

export async function moveMapSymbol(
  db: Queryable,
  frameOperationId: string,
  id: string,
  lat: number,
  lng: number,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  assertLatLng(lat, lng);
  // Manuelles Verschieben setzt die Positionsquelle zurück auf manuell;
  // eine spätere Live-Meldung überschreibt sie wieder.
  const { rows } = await db.query(
    "UPDATE map_symbols SET lat = $3, lng = $4, position_source = 'manual' WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id, lat, lng],
  );
  assertFound(rows);
}

export async function updateMapSymbolComposition(
  db: Queryable,
  frameOperationId: string,
  id: string,
  composition: SymbolComposition,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  assertComposition(composition);
  const { rows } = await db.query(
    "UPDATE map_symbols SET composition = $3 WHERE frame_operation_id = $1 AND id = $2 RETURNING id",
    [frameOperationId, id, JSON.stringify(composition)],
  );
  assertFound(rows);
}

export const symbolName = (composition: SymbolComposition) =>
  composition.text?.trim() || "Ohne Bezeichnung";

/**
 * Löscht ein Kartenzeichen. Folgte es einem Traccar-Gerät, endet die
 * Zuordnung; das darf nur, wer Traccar verwaltet (`mayReleaseTracker`), und
 * das technische Einsatzprotokoll hält es in derselben Transaktion fest.
 */
export async function deleteMapSymbol(
  db: Db,
  frameOperationId: string,
  id: string,
  actor: string,
  mayReleaseTracker: boolean,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(id);
  await db.transaction((tx) =>
    removeMapSymbol(tx, frameOperationId, id, actor, mayReleaseTracker),
  );
}

/**
 * Der Kern von {@link deleteMapSymbol} in einer schon laufenden Transaktion,
 * etwa wenn ein Einsatz seine selbst angelegte Einsatzstelle abgibt.
 */
export async function removeMapSymbol(
  tx: Queryable,
  frameOperationId: string,
  id: string,
  actor: string,
  mayReleaseTracker: boolean,
): Promise<void> {
  {
    // Ein verknüpftes Fahrzeug bleibt eingesetzt; nur die Verknüpfung fällt
    // weg (die Datenbank setzt sie auf NULL), und das Protokoll sagt es.
    const { rows: linked } = await tx.query<{ call_sign: string }>(
      `SELECT call_sign FROM frame_operation_vehicles
        WHERE map_symbol_id = $1 AND frame_operation_id = $2 AND released_at IS NULL`,
      [id, frameOperationId],
    );
    // Ebenso verliert ein Einsatz nur seine Einsatzstelle; auch das sagt das
    // Protokoll.
    const { rows: sites } = await tx.query<{ number: number }>(
      `SELECT number FROM incidents
        WHERE map_symbol_id = $1 AND frame_operation_id = $2 ORDER BY number`,
      [id, frameOperationId],
    );
    const { rows } = await tx.query<{
      composition: SymbolComposition;
      traccar_device_id: number | null;
    }>(
      `DELETE FROM map_symbols WHERE frame_operation_id = $1 AND id = $2
       RETURNING composition, traccar_device_id`,
      [frameOperationId, id],
    );
    assertFound(rows);
    const { composition, traccar_device_id } = rows[0];
    for (const { number } of sites) {
      await appendLogEntry(tx, {
        frameOperationId,
        kind: "einsatz-geändert",
        actor,
        text: `Einsatzstelle von ${incidentName(number)} gelöscht`,
      });
    }
    if (linked[0]) {
      await appendLogEntry(tx, {
        frameOperationId,
        kind: "fahrzeug-verknüpfung-gelöst",
        actor,
        text: `Kartenzeichen „${symbolName(composition)}“ gelöscht, Verknüpfung mit Fahrzeug „${linked[0].call_sign}“ gelöst`,
      });
    }
    if (traccar_device_id === null) return;
    if (!mayReleaseTracker) {
      throw new ValidationError(
        "Ein Kartenzeichen mit Traccar-Gerät dürfen nur Führung und Admin löschen.",
      );
    }
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "traccar-gelöst",
      actor,
      text: `Traccar-Gerät (ID ${traccar_device_id}) gelöst, Kartenzeichen „${symbolName(composition)}“ gelöscht`,
    });
  }
}

/** Kein Kartenzeichen dieser ID im genannten Rahmeneinsatz – nie dort gewesen oder schon gelöscht. */
export function assertFound(rows: unknown[]): void {
  if (rows.length === 0) {
    throw new ValidationError("Kartenzeichen nicht gefunden.");
  }
}
