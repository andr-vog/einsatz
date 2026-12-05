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
 * Hält einen Lesezugriff auf ein Patientenprotokoll fest (Spezifikation 20,
 * Voraussetzung 4), ohne Inhalte. Gehört in dieselbe Transaktion wie das
 * Lesen; ändern oder löschen lässt sich der Eintrag danach nicht mehr.
 */
export async function logRecordRead(
  db: Queryable,
  recordId: string,
  reader: Reader,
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
    `INSERT INTO patient.read_log (id, record_id, reader, reader_user_id, device)
     VALUES ($1, $2, $3, $4, $5)`,
    [randomUUID(), recordId, reader.name, reader.userId, reader.device],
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
