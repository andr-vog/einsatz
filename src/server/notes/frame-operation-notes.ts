import type { Db, Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { ValidationError } from "@/server/validation";

/** Höchstlänge einer Notiz; die Datenbank prüft dieselbe Grenze. */
export const NOTE_MAX = 2000;

/** Die Notiz eines Rahmeneinsatzes (Spezifikation 23, Baustein „Notiz“). */
export interface FrameOperationNote {
  text: string;
  updatedAt: Date;
  updatedBy: string;
}

interface Row {
  text: string;
  updated_at: string | Date;
  updated_by: string;
}

export async function getNote(
  db: Queryable,
  frameOperationId: string,
): Promise<FrameOperationNote | null> {
  if (!isUuid(frameOperationId)) return null;
  const { rows } = await db.query<Row>(
    "SELECT text, updated_at, updated_by FROM frame_operation_notes WHERE frame_operation_id = $1",
    [frameOperationId],
  );
  const row = rows[0];
  return row
    ? {
        text: row.text,
        updatedAt: new Date(row.updated_at),
        updatedBy: row.updated_by,
      }
    : null;
}

/**
 * Setzt die Notiz eines Rahmeneinsatzes (Admin, Führung). Jede Änderung
 * steht mit dem neuen Text im technischen Einsatzprotokoll, nicht im ETB;
 * ändert sich nichts, geschieht nichts. Leer ist erlaubt (Notiz geleert).
 */
export async function saveNote(
  db: Db,
  input: { frameOperationId: string; text: string; actor: string },
): Promise<void> {
  if (typeof input.text !== "string") {
    throw new ValidationError("Ungültige Notiz.");
  }
  const text = input.text.trim();
  if (text.length > NOTE_MAX) {
    throw new ValidationError(
      `Die Notiz darf höchstens ${NOTE_MAX} Zeichen haben.`,
    );
  }
  if (!isUuid(input.frameOperationId)) {
    throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  }
  await db.transaction(async (tx) => {
    const { rows: found } = await tx.query(
      "SELECT 1 FROM frame_operations WHERE id = $1",
      [input.frameOperationId],
    );
    if (!found[0]) throw new ValidationError("Rahmeneinsatz nicht gefunden.");
    const { rows: before } = await tx.query<{ text: string }>(
      "SELECT text FROM frame_operation_notes WHERE frame_operation_id = $1 FOR UPDATE",
      [input.frameOperationId],
    );
    if ((before[0]?.text ?? "") === text && before[0]) return;
    if (!before[0] && text === "") return;
    await tx.query(
      `INSERT INTO frame_operation_notes (frame_operation_id, text, updated_by)
       VALUES ($1, $2, $3)
       ON CONFLICT (frame_operation_id)
       DO UPDATE SET text = EXCLUDED.text, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [input.frameOperationId, text, input.actor],
    );
    await appendLogEntry(tx, {
      frameOperationId: input.frameOperationId,
      kind: "notiz-geändert",
      actor: input.actor,
      text: text === "" ? "Notiz geleert" : `Notiz geändert: ${text}`,
    });
  });
}
