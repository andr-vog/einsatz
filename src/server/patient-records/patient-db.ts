import { Pool } from "pg";
import { createPgDb, type Db } from "@/server/db/db";

/**
 * Die Verbindung des Patientenmoduls (Spezifikation 20, Voraussetzung 3):
 * ein eigener Pool mit der Rolle aus `PATIENT_DATABASE_URL`, die als einzige
 * an das Schema `patient` kommt. Die übrige App mit `getDb()` kommt dort
 * nicht hin. Ohne `PATIENT_DATABASE_URL` ist das Patientenprotokoll aus.
 */

// Über HMR/Serverstarts hinweg denselben Pool wiederverwenden.
const globalForPatientDb = globalThis as unknown as {
  einsatzPatientPool?: Pool;
};

/** Ob das Patientenprotokoll eingerichtet ist. */
export function patientRecordsEnabled(): boolean {
  return Boolean(process.env.PATIENT_DATABASE_URL);
}

/** {@link Db} mit der Rolle des Patientenmoduls. */
export function getPatientDb(): Db {
  if (!globalForPatientDb.einsatzPatientPool) {
    const connectionString = process.env.PATIENT_DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        "Das Patientenprotokoll ist nicht eingerichtet (PATIENT_DATABASE_URL fehlt).",
      );
    }
    globalForPatientDb.einsatzPatientPool = new Pool({ connectionString });
  }
  const db = createPgDb(globalForPatientDb.einsatzPatientPool);
  return {
    ...db,
    async close() {
      await db.close();
      globalForPatientDb.einsatzPatientPool = undefined;
    },
  };
}
