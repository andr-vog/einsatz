import { randomUUID } from "node:crypto";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import {
  isUhsSectionColor,
  UHS_SECTION_COLOR_LABELS,
  UHS_SECTION_NAME_MAX,
  UHS_SECTION_PLACES_MAX,
  type UhsSectionColor,
  type UhsSectionInput,
} from "@/uhs/uhs-section";

/**
 * UHS-Bereiche (Spezifikation 22): je UHS eine geordnete Liste, die mit der
 * Standardvorlage aus dem Admin beginnt (das legt ein Trigger beim Anlegen
 * der UHS an) und danach von Admin, Führung und UHS-Gerät gepflegt wird.
 * Ein Bereich wird nie gelöscht, nur stillgelegt. Jede Änderung steht im
 * technischen Einsatzprotokoll, nicht im ETB.
 */

export interface UhsSection extends UhsSectionInput {
  id: string;
  stationId: string;
  position: number;
  retired: boolean;
}

export interface UhsSectionTemplate extends UhsSectionInput {
  id: string;
}

export const SECTION_NOT_FOUND = "Bereich nicht gefunden.";
const NAME_TAKEN = "Einen Bereich mit diesem Namen hat die UHS schon.";
const TEMPLATES_MAX = 20;

interface SectionRow {
  id: string;
  station_id: string;
  position: number;
  name: string;
  places: number | null;
  color: UhsSectionColor | null;
  retired_at: Date | string | null;
}

const toSection = (row: SectionRow): UhsSection => ({
  id: row.id,
  stationId: row.station_id,
  position: row.position,
  name: row.name,
  places: row.places,
  color: row.color,
  retired: row.retired_at !== null,
});

const COLUMNS = "id, station_id, position, name, places, color, retired_at";

/** Prüft die Angaben eines Bereichs aus der Eingabe. */
export function readUhsSectionInput(raw: unknown): UhsSectionInput {
  if (typeof raw !== "object" || raw === null) {
    throw new ValidationError("Angaben zum Bereich fehlen.");
  }
  const { name, places, color } = raw as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim()) {
    throw new ValidationError("Der Bereich braucht einen Namen.");
  }
  if (name.trim().length > UHS_SECTION_NAME_MAX) {
    throw new ValidationError(
      `Der Name ist länger als ${UHS_SECTION_NAME_MAX} Zeichen.`,
    );
  }
  if (
    places !== null &&
    places !== undefined &&
    (typeof places !== "number" ||
      !Number.isInteger(places) ||
      places < 1 ||
      places > UHS_SECTION_PLACES_MAX)
  ) {
    throw new ValidationError(
      `Plätze: eine ganze Zahl von 1 bis ${UHS_SECTION_PLACES_MAX} oder leer.`,
    );
  }
  if (color !== null && color !== undefined && !isUhsSectionColor(color)) {
    throw new ValidationError("Unbekannte Farbe.");
  }
  return {
    name: name.trim(),
    places: places ?? null,
    color: color ?? null,
  };
}

/** „Behandlung liegend (4 Plätze, Rot)“ für das technische Protokoll. */
function described(input: UhsSectionInput): string {
  const extra = [
    input.places === null
      ? null
      : `${input.places} ${input.places === 1 ? "Platz" : "Plätze"}`,
    input.color === null ? null : UHS_SECTION_COLOR_LABELS[input.color],
  ].filter(Boolean);
  return `„${input.name}“${extra.length ? ` (${extra.join(", ")})` : ""}`;
}

/** Die Bereiche aller UHS eines Rahmeneinsatzes, je UHS in ihrer Reihenfolge. */
export async function listUhsSections(
  db: Queryable,
  frameOperationId: string,
  options: { includeRetired?: boolean } = {},
): Promise<UhsSection[]> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<SectionRow>(
    `SELECT ${COLUMNS} FROM uhs_sections
      WHERE frame_operation_id = $1
        ${options.includeRetired ? "" : "AND retired_at IS NULL"}
      ORDER BY station_id, position, created_at, id`,
    [frameOperationId],
  );
  return rows.map(toSection);
}

/** Die UHS einer Stelle: Name und Rahmeneinsatz; sonst ein Fehler. */
async function uhsStation(
  db: Queryable,
  stationId: string,
): Promise<{ name: string; frameOperationId: string }> {
  assertUuid(stationId);
  const { rows } = await db.query<{ name: string; frame_operation_id: string }>(
    "SELECT name, frame_operation_id FROM stations WHERE id = $1 AND kind = 'uhs'",
    [stationId],
  );
  if (!rows[0]) throw new ValidationError("UHS nicht gefunden.");
  return { name: rows[0].name, frameOperationId: rows[0].frame_operation_id };
}

async function withNameCheck<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (isUniqueViolation(err)) throw new ValidationError(NAME_TAKEN);
    throw err;
  }
}

/** Legt einen Bereich am Ende der Liste einer UHS an; liefert den Rahmeneinsatz. */
export async function createUhsSection(
  db: Db,
  input: { stationId: string; section: unknown; actor: string },
): Promise<{ id: string; frameOperationId: string }> {
  const section = readUhsSectionInput(input.section);
  const station = await uhsStation(db, input.stationId);
  const id = randomUUID();
  await withNameCheck(() =>
    db.transaction(async (tx) => {
      await lockOpenFrameOperation(tx, station.frameOperationId);
      await tx.query(
        `INSERT INTO uhs_sections
           (id, frame_operation_id, station_id, position, name, places, color, created_by)
         SELECT $1, $2, $3, COALESCE(MAX(position), 0) + 1, $4, $5, $6, $7
           FROM uhs_sections WHERE station_id = $3`,
        [
          id,
          station.frameOperationId,
          input.stationId,
          section.name,
          section.places,
          section.color,
          input.actor,
        ],
      );
      await appendLogEntry(tx, {
        frameOperationId: station.frameOperationId,
        kind: "uhs-bereich-angelegt",
        actor: input.actor,
        text: `${station.name}: Bereich ${described(section)} angelegt`,
      });
    }),
  );
  return { id, frameOperationId: station.frameOperationId };
}

/**
 * Sperrt einen nicht stillgelegten Bereich; mit `stationId` nur einen dieser
 * UHS (UHS-Gerät).
 */
async function lockSection(
  tx: Queryable,
  sectionId: string,
  stationId: string | undefined,
): Promise<SectionRow & { frame_operation_id: string; station: string }> {
  assertUuid(sectionId);
  const { rows } = await tx.query<
    SectionRow & { frame_operation_id: string; station: string }
  >(
    `SELECT u.id, u.station_id, u.position, u.name, u.places, u.color,
            u.retired_at, u.frame_operation_id, s.name AS station
       FROM uhs_sections u JOIN stations s ON s.id = u.station_id
      WHERE u.id = $1 AND u.retired_at IS NULL FOR UPDATE OF u`,
    [sectionId],
  );
  const row = rows[0];
  if (!row || (stationId !== undefined && row.station_id !== stationId)) {
    throw new ValidationError(SECTION_NOT_FOUND);
  }
  return row;
}

/** Ändert Name, Plätze oder Farbe eines Bereichs; liefert den Rahmeneinsatz. */
export async function updateUhsSection(
  db: Db,
  input: {
    sectionId: string;
    section: unknown;
    actor: string;
    /** Nur ein Bereich dieser UHS (UHS-Gerät). */
    stationId?: string;
  },
): Promise<string> {
  const section = readUhsSectionInput(input.section);
  return withNameCheck(() =>
    db.transaction(async (tx) => {
      const row = await lockSection(tx, input.sectionId, input.stationId);
      await lockOpenFrameOperation(tx, row.frame_operation_id);
      await tx.query(
        "UPDATE uhs_sections SET name = $2, places = $3, color = $4 WHERE id = $1",
        [row.id, section.name, section.places, section.color],
      );
      await appendLogEntry(tx, {
        frameOperationId: row.frame_operation_id,
        kind: "uhs-bereich-geändert",
        actor: input.actor,
        text: `${row.station}: Bereich ${described(toSection(row))} geändert in ${described(section)}`,
      });
      return row.frame_operation_id;
    }),
  );
}

/** Schiebt einen Bereich in der Liste seiner UHS um eins nach oben oder unten. */
export async function moveUhsSection(
  db: Db,
  input: { sectionId: string; direction: unknown; stationId?: string },
): Promise<string> {
  if (input.direction !== "up" && input.direction !== "down") {
    throw new ValidationError("Unbekannte Richtung.");
  }
  const up = input.direction === "up";
  return db.transaction(async (tx) => {
    const row = await lockSection(tx, input.sectionId, input.stationId);
    await lockOpenFrameOperation(tx, row.frame_operation_id);
    const { rows } = await tx.query<{ id: string; position: number }>(
      `SELECT id, position FROM uhs_sections
        WHERE station_id = $1 AND retired_at IS NULL
        ORDER BY position, created_at, id FOR UPDATE`,
      [row.station_id],
    );
    const index = rows.findIndex((r) => r.id === row.id);
    const other = rows[up ? index - 1 : index + 1];
    if (other) {
      const order = rows.map((r) => r.id);
      order[index] = other.id;
      order[up ? index - 1 : index + 1] = row.id;
      for (const [i, id] of order.entries()) {
        await tx.query("UPDATE uhs_sections SET position = $2 WHERE id = $1", [
          id,
          i + 1,
        ]);
      }
    }
    return row.frame_operation_id;
  });
}

/**
 * Legt einen Bereich still: Er taucht nicht mehr auf, sein Verlauf bleibt.
 * `occupied` prüft in derselben Sperre, ob noch Patienten darin liegen; die
 * Belegung liegt im Schema `patient`, an das diese Verbindung nicht kommt.
 */
export async function retireUhsSection(
  db: Db,
  input: {
    sectionId: string;
    actor: string;
    stationId?: string;
    occupied: (sectionId: string) => Promise<boolean>;
  },
): Promise<string> {
  return db.transaction(async (tx) => {
    const row = await lockSection(tx, input.sectionId, input.stationId);
    await lockOpenFrameOperation(tx, row.frame_operation_id);
    if (await input.occupied(row.id)) {
      throw new ValidationError(
        "Im Bereich liegen noch Patienten; erst verlegen, dann stilllegen.",
      );
    }
    await tx.query(
      `UPDATE uhs_sections SET retired_at = clock_timestamp(), retired_by = $2
        WHERE id = $1`,
      [row.id, input.actor],
    );
    await appendLogEntry(tx, {
      frameOperationId: row.frame_operation_id,
      kind: "uhs-bereich-stillgelegt",
      actor: input.actor,
      text: `${row.station}: Bereich „${row.name}“ stillgelegt`,
    });
    return row.frame_operation_id;
  });
}

/** Ein Bereich zum Belegen: nicht stillgelegt und an dieser UHS; sonst ein Fehler. */
export async function activeUhsSection(
  db: Queryable,
  sectionId: string,
  stationId: string,
): Promise<UhsSection> {
  assertUuid(sectionId);
  const { rows } = await db.query<SectionRow>(
    `SELECT ${COLUMNS} FROM uhs_sections
      WHERE id = $1 AND station_id = $2 AND retired_at IS NULL`,
    [sectionId, stationId],
  );
  if (!rows[0]) throw new ValidationError(SECTION_NOT_FOUND);
  return toSection(rows[0]);
}

/** Die Standardvorlage in ihrer Reihenfolge. */
export async function listUhsSectionTemplates(
  db: Queryable,
): Promise<UhsSectionTemplate[]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    places: number | null;
    color: UhsSectionColor | null;
  }>(
    "SELECT id, name, places, color FROM uhs_section_templates ORDER BY position, id",
  );
  return rows;
}

/**
 * Ersetzt die Standardvorlage (Admin). Sie gilt für UHS, die danach angelegt
 * werden; bestehende bleiben, wie sie sind. Steht im Systemprotokoll.
 */
export async function saveUhsSectionTemplates(
  db: Db,
  input: { sections: unknown; actor: string },
): Promise<void> {
  if (!Array.isArray(input.sections)) {
    throw new ValidationError("Die Vorlage ist keine Liste.");
  }
  if (input.sections.length > TEMPLATES_MAX) {
    throw new ValidationError(
      `Die Vorlage hat höchstens ${TEMPLATES_MAX} Bereiche.`,
    );
  }
  const sections = input.sections.map(readUhsSectionInput);
  const names = new Set(sections.map((s) => s.name.toLowerCase()));
  if (names.size !== sections.length) {
    throw new ValidationError(
      "Jeder Name darf in der Vorlage nur einmal vorkommen.",
    );
  }
  await db.transaction(async (tx) => {
    await tx.query("DELETE FROM uhs_section_templates");
    for (const [i, s] of sections.entries()) {
      await tx.query(
        `INSERT INTO uhs_section_templates (id, position, name, places, color)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), i + 1, s.name, s.places, s.color],
      );
    }
    await appendSystemLogEntry(tx, {
      kind: "einstellung-geändert",
      actor: input.actor,
      text: `Standardvorlage der UHS-Bereiche: ${
        sections.length ? sections.map(described).join(", ") : "leer"
      }`,
    });
  });
}
