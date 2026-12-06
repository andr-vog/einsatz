import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { deleteFrameOperationUploads } from "@/server/image-overlays/image-storage";
import type { PatientKeyStore } from "@/server/patient-records/key-store";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { endViewLinkConnectionsOf } from "@/server/viewlinks/view-links";
import {
  type FrameOperation,
  getFrameOperation,
  listFrameOperations,
} from "./frame-operations";

/**
 * Übungen (Andreas, 06.12.2026): Rahmeneinsätze, die als Übung/Test angelegt
 * sind, zählen in einer eigenen Reihe („T-2026-003“) und lassen sich vom
 * Admin vollständig löschen. Echte bleiben unlöschbar; das hält die
 * Datenbank fest (Migration 076), nicht nur diese Funktionen.
 */

/** Was die Seite „Übungen“ der Datenversorgung zeigt. */
export interface ExerciseOverview {
  /** Alle Übungen, neueste zuerst. */
  exercises: FrameOperation[];
  /**
   * Rahmeneinsätze von vor den Übungen ohne Patientenprotokoll: Sie lassen
   * sich einmal nachträglich als Übung kennzeichnen.
   */
  candidates: FrameOperation[];
}

export async function listExercises(db: Queryable): Promise<ExerciseOverview> {
  const all = await listFrameOperations(db);
  const { rows } = await db.query<{ id: string }>(
    `SELECT c.frame_operation_id AS id FROM exercise_candidates c
      WHERE NOT frame_operation_has_patient_records(c.frame_operation_id)`,
  );
  const candidates = new Set(rows.map((row) => row.id));
  return {
    exercises: all.filter((o) => o.exercise),
    candidates: all.filter((o) => !o.exercise && candidates.has(o.id)),
  };
}

/** Eine Meldung der Datenbank (`RAISE EXCEPTION`) als Fehler fürs Formular. */
async function refusedByDb<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "P0001" || code === "EIN02") {
      throw new ValidationError((error as Error).message);
    }
    throw error;
  }
}

/**
 * Kennzeichnet einen Rahmeneinsatz von vor den Übungen nachträglich als
 * Übung. Er bekommt die nächste Nummer der Übungsreihe; seine bisherige wird
 * frei. Steht im technischen Einsatzprotokoll und im Systemprotokoll.
 */
export async function markAsExercise(
  db: Db,
  id: string,
  actor: string,
): Promise<FrameOperation> {
  assertUuid(id);
  return db.transaction(async (tx) => {
    const before = await getFrameOperation(tx, id);
    if (!before) throw new ValidationError("Den Rahmeneinsatz gibt es nicht.");
    if (before.exercise) {
      throw new ValidationError(`${before.number} ist schon eine Übung.`);
    }
    await refusedByDb(() =>
      tx.query("UPDATE frame_operations SET exercise = true WHERE id = $1", [
        id,
      ]),
    );
    const after = (await getFrameOperation(tx, id)) as FrameOperation;
    const text = `Als Übung gekennzeichnet: ${before.number} ist jetzt ${after.number}`;
    await appendLogEntry(tx, {
      frameOperationId: id,
      kind: "als-übung-gekennzeichnet",
      actor,
      text,
    });
    await appendSystemLogEntry(tx, {
      kind: "übung-gekennzeichnet",
      actor,
      text: `${text} („${after.name}“)`,
    });
    return after;
  });
}

/**
 * Löscht eine Übung vollständig: erst ihre Patientenprotokolle samt
 * Schlüssel (wenn das Patientenprotokoll eingerichtet ist), dann alles
 * Übrige mit einem Eintrag im Systemprotokoll, zuletzt das Verzeichnis mit
 * den Bildern der Overlays. Ein echter Rahmeneinsatz lässt sich so nicht löschen.
 */
export async function deleteExercise(
  ctx: { db: Db; patient: { pdb: Db; keys: PatientKeyStore } | null },
  id: string,
  actor: string,
  /** Die Nummer, die der Admin zur Bestätigung abgetippt hat. */
  confirmedNumber: string,
): Promise<void> {
  assertUuid(id);
  const frameOperation = await getFrameOperation(ctx.db, id);
  if (!frameOperation) {
    throw new ValidationError("Den Rahmeneinsatz gibt es nicht.");
  }
  if (!frameOperation.exercise) {
    throw new ValidationError("Nur Übungen lassen sich löschen.");
  }
  if (
    typeof confirmedNumber !== "string" ||
    confirmedNumber.trim().toUpperCase() !== frameOperation.number
  ) {
    throw new ValidationError(
      `Zum Löschen die Nummer ${frameOperation.number} eingeben.`,
    );
  }
  let records = 0;
  if (ctx.patient) {
    const { pdb, keys } = ctx.patient;
    records = await refusedByDb(async () => {
      const { rows } = await pdb.query<{ n: number }>(
        "SELECT patient.purge_exercise($1) AS n",
        [id],
      );
      return rows[0].n;
    });
    await keys.destroy(id);
  }
  await refusedByDb(() =>
    ctx.db.transaction(async (tx) => {
      await tx.query("SELECT delete_exercise($1)", [id]);
      const patients =
        records === 0
          ? ""
          : `, mit ${records} ${records === 1 ? "Patientenprotokoll" : "Patientenprotokollen"} und deren Schlüssel`;
      await appendSystemLogEntry(tx, {
        kind: "übung-gelöscht",
        actor,
        text: `Übung ${frameOperation.number} „${frameOperation.name}“ gelöscht${patients}`,
      });
    }),
  );
  endViewLinkConnectionsOf(id);
  await deleteFrameOperationUploads(id);
}
