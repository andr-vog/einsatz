import { randomUUID } from "node:crypto";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  frameOperationKind,
  lockOpenFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { assertUuid, trimmedText, ValidationError } from "@/server/validation";

/**
 * Ein Abschnitt eines Rahmeneinsatzes (Backlog 13): eine reine Gruppierung
 * seiner Einsätze, z. B. ein Streckenabschnitt. Ohne Leitung, ohne Bereich
 * auf der Karte, nie löschbar.
 */
export interface Section {
  id: string;
  frameOperationId: string;
  name: string;
}

interface Row {
  id: string;
  frame_operation_id: string;
  name: string;
}

const toSection = (row: Row): Section => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  name: row.name,
});

const COLUMNS = "id, frame_operation_id, name";

function requireName(value: unknown): string {
  const name = trimmedText(value, "Der Name", 100);
  if (!name) throw new ValidationError("Der Name darf nicht leer sein.");
  return name;
}

/** Legt einen Abschnitt unter einem offenen Rahmeneinsatz an; ins technische Protokoll. */
export async function createSection(
  db: Db,
  input: { frameOperationId: string; name: string; actor: string },
): Promise<Section> {
  assertUuid(input.frameOperationId);
  const name = requireName(input.name);
  return db.transaction(async (tx) => {
    await lockSectionsOf(tx, input.frameOperationId);
    const { rows } = await rejectingDuplicateName(() =>
      tx.query<Row>(
        `INSERT INTO sections (id, frame_operation_id, name)
         VALUES ($1, $2, $3)
         RETURNING ${COLUMNS}`,
        [randomUUID(), input.frameOperationId, name],
      ),
    );
    await appendLogEntry(tx, {
      frameOperationId: input.frameOperationId,
      kind: "abschnitt-angelegt",
      actor: input.actor,
      text: `Abschnitt „${name}“ angelegt`,
    });
    return toSection(rows[0]);
  });
}

/** Benennt einen Abschnitt um; ändert sich nichts, geschieht nichts. */
export async function renameSection(
  db: Db,
  input: { id: string; name: string; actor: string },
): Promise<Section> {
  const name = requireName(input.name);
  return db.transaction(async (tx) => {
    const section = await getSection(tx, input.id);
    if (!section) throw new ValidationError("Abschnitt nicht gefunden.");
    await lockSectionsOf(tx, section.frameOperationId);
    // NO KEY: Einsätze verweisen per Fremdschlüssel (FOR KEY SHARE) darauf.
    const { rows: locked } = await tx.query<Row>(
      `SELECT ${COLUMNS} FROM sections WHERE id = $1 FOR NO KEY UPDATE`,
      [section.id],
    );
    const before = toSection(locked[0]);
    if (before.name === name) return before;
    const { rows } = await rejectingDuplicateName(() =>
      tx.query<Row>(
        `UPDATE sections SET name = $2 WHERE id = $1 RETURNING ${COLUMNS}`,
        [section.id, name],
      ),
    );
    await appendLogEntry(tx, {
      frameOperationId: section.frameOperationId,
      kind: "abschnitt-umbenannt",
      actor: input.actor,
      text: `Abschnitt „${before.name}“ umbenannt in „${name}“`,
    });
    return toSection(rows[0]);
  });
}

export async function getSection(
  db: Queryable,
  id: string,
): Promise<Section | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM sections WHERE id = $1`,
    [id],
  );
  return rows[0] ? toSection(rows[0]) : null;
}

/** Die Abschnitte eines Rahmeneinsatzes, nach Name. */
export async function listSections(
  db: Queryable,
  frameOperationId: string,
): Promise<Section[]> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM sections WHERE frame_operation_id = $1
      ORDER BY lower(name), id`,
    [frameOperationId],
  );
  return rows.map(toSection);
}

/** Übersetzt den Verstoß gegen den eindeutigen Namen (sections_frame_operation_name_idx). */
async function rejectingDuplicateName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ValidationError(
        "Einen Abschnitt mit diesem Namen gibt es schon.",
      );
    }
    throw err;
  }
}

/** Warum ein Einzeleinsatz keine Abschnitte hat. */
export const NO_SECTIONS_IN_SINGLE =
  "Abschnitte gibt es erst nach „Zum Rahmeneinsatz erweitern“.";

/**
 * Sperrt den offenen Rahmeneinsatz für eine Änderung an seinen Abschnitten;
 * ein Einzeleinsatz hat keine.
 */
async function lockSectionsOf(tx: Queryable, frameOperationId: string) {
  await lockOpenFrameOperation(tx, frameOperationId);
  if ((await frameOperationKind(tx, frameOperationId)) === "single") {
    throw new ValidationError(NO_SECTIONS_IN_SINGLE);
  }
}
