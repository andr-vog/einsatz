import { getDb } from "@/server/db/pg";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { patientKeyStore } from "./key-store";
import { getPatientDb, patientRecordsEnabled } from "./patient-db";
import type { PatientContext } from "./records";

/**
 * Aufbewahrung der Patientenprotokolle (Spezifikation 20, Entscheidung 1,
 * Voraussetzung 7): 10 Jahre nach dem Ende des Rahmeneinsatzes löscht die
 * Datenbank Protokolle samt Werten, Änderungsverlauf, Versorgungskette,
 * Nachträgen, PDF/A und Lesezugriffs-Protokoll (`patient.purge_expired()`,
 * die Frist steht dort). Danach vernichtet die App den Schlüssel des
 * Rahmeneinsatzes; damit sind die Protokolle auch in alten Sicherungen
 * unlesbar.
 */

/** Einmal am Tag. */
export const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface PurgedFrameOperation {
  frameOperationId: string;
  /** Wie viele Protokolle dieser Lauf gelöscht hat. */
  records: number;
}

/**
 * Löscht, was abgelaufen ist, und vernichtet die Schlüssel aller
 * abgelaufenen Rahmeneinsätze, auch einen, der etwa aus einer Sicherung des
 * Volumes zurückkam. Das technische Einsatzprotokoll erfährt nur die Zahl.
 */
export async function purgeExpiredRecords(
  ctx: PatientContext,
): Promise<PurgedFrameOperation[]> {
  const { rows } = await ctx.pdb.query<{
    frame_operation_id: string;
    records: number;
  }>("SELECT frame_operation_id, records FROM patient.purge_expired()");
  for (const row of rows) {
    await ctx.keys.destroy(row.frame_operation_id);
    if (row.records === 0) continue;
    await appendLogEntry(ctx.db, {
      frameOperationId: row.frame_operation_id,
      kind: "patientenprotokolle-gelöscht",
      actor: null,
      text: `${row.records} ${row.records === 1 ? "Patientenprotokoll" : "Patientenprotokolle"} nach Ablauf der Aufbewahrung gelöscht, Schlüssel vernichtet`,
    });
  }
  return rows.map((row) => ({
    frameOperationId: row.frame_operation_id,
    records: row.records,
  }));
}

/** An globalThis gepinnt wie die übrigen Läufe: Im Dev-Modus tickt nur einer. */
const globalForRetention = globalThis as unknown as {
  __einsatzPatientRetention?: ReturnType<typeof setInterval>;
};

/**
 * Löscht beim Start und danach täglich abgelaufene Patientenprotokolle, wenn
 * das Patientenprotokoll eingerichtet ist. Ein Fehler hält den Server nicht
 * an; der nächste Lauf versucht es erneut.
 */
export function startPatientRetention(
  run: () => Promise<unknown> = async () => {
    if (!patientRecordsEnabled()) return;
    await purgeExpiredRecords({
      db: getDb(),
      pdb: getPatientDb(),
      keys: patientKeyStore(),
    });
  },
): void {
  if (globalForRetention.__einsatzPatientRetention) return;
  const tick = () => {
    run().catch((error) =>
      console.error("Abgelaufene Patientenprotokolle nicht gelöscht:", error),
    );
  };
  tick();
  globalForRetention.__einsatzPatientRetention = setInterval(
    tick,
    RETENTION_INTERVAL_MS,
  );
}

export function stopPatientRetention(): void {
  clearInterval(globalForRetention.__einsatzPatientRetention);
  globalForRetention.__einsatzPatientRetention = undefined;
}
