import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";
import { assertUuid, ValidationError } from "@/server/validation";

/** Wer liest, als Momentaufnahme. */
export interface Reader {
  /** Nutzername bzw. Stelle und Gerät, etwa „UHS 1 · UHS-Gerät 2“. */
  name: string;
  /** Das Konto, wenn ein Nutzer liest; `null` bei einem Gerät ohne Konto. */
  userId: string | null;
  /** Das Gerät, etwa die Kennung des Browsers oder „UHS-Gerät 2“. */
  device: string;
}

export interface RecordRead {
  readAt: Date;
  reader: string;
  userId: string | null;
  device: string;
}

/**
 * So lange nach einem Eintrag gehen gleiche Lesezugriffe (dasselbe
 * Protokoll, derselbe Leser, dasselbe Gerät) in ihm auf, etwa die
 * Live-Aktualisierungen beim Mitlesen (Andreas, 05.12.2026).
 */
export const READ_MERGE_MS = 60_000;

/**
 * Hält einen Lesezugriff auf ein Patientenprotokoll fest (Spezifikation 20,
 * Voraussetzung 4), ohne Inhalte. Ein gleicher Zugriff innerhalb einer
 * Minute nach dem letzten Eintrag ist in diesem schon enthalten und ergibt
 * keinen neuen; der Eintrag selbst bleibt, wie er ist. Ändern oder löschen
 * lässt sich ein Eintrag nicht.
 */
export async function logRecordRead(
  db: Queryable,
  recordId: string,
  reader: Reader,
  now: Date = new Date(),
): Promise<void> {
  assertUuid(recordId);
  if (reader.userId !== null) assertUuid(reader.userId);
  if (typeof reader.name !== "string" || !reader.name.trim()) {
    throw new ValidationError("Wer liest, fehlt.");
  }
  if (typeof reader.device !== "string" || !reader.device.trim()) {
    throw new ValidationError("Das Gerät fehlt.");
  }
  await db.query(
    `INSERT INTO patient.read_log (id, record_id, reader, reader_user_id, device, read_at)
     SELECT $1, $2, $3, $4, $5, $6
      WHERE NOT EXISTS (
        SELECT 1 FROM patient.read_log
         WHERE record_id = $2 AND reader = $3
           AND reader_user_id IS NOT DISTINCT FROM $4 AND device = $5
           AND read_at <= $6 AND read_at > $6::timestamptz - $7 * interval '1 millisecond')`,
    [
      randomUUID(),
      recordId,
      reader.name,
      reader.userId,
      reader.device,
      now,
      READ_MERGE_MS,
    ],
  );
}

/** Die Lesezugriffe auf ein Protokoll, älteste zuerst, etwa für eine Auskunft. */
export async function listRecordReads(
  db: Queryable,
  recordId: string,
): Promise<RecordRead[]> {
  assertUuid(recordId);
  const { rows } = await db.query<{
    read_at: Date | string;
    reader: string;
    reader_user_id: string | null;
    device: string;
  }>(
    `SELECT read_at, reader, reader_user_id, device FROM patient.read_log
      WHERE record_id = $1 ORDER BY read_at, id`,
    [recordId],
  );
  return rows.map((row) => ({
    readAt: new Date(row.read_at),
    reader: row.reader,
    userId: row.reader_user_id,
    device: row.device,
  }));
}
