import type { Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";

type FrameOperationOf = (db: Queryable) => Promise<string | null>;

/** Der Rahmeneinsatz eines Objekts über eine Abfrage, die zu `id` die Rahmeneinsatz-ID liefert. */
const lookup =
  (sql: string) =>
  (id: string): FrameOperationOf =>
  async (db) => {
    if (typeof id !== "string" || !isUuid(id)) return null;
    const { rows } = await db.query<{ frame_operation_id: string }>(sql, [id]);
    return rows[0]?.frame_operation_id ?? null;
  };

export const frameOperationOfEntry = lookup(
  "SELECT frame_operation_id FROM journal_entries WHERE id = $1",
);

export const frameOperationOfStation = lookup(
  "SELECT frame_operation_id FROM stations WHERE id = $1",
);

export const frameOperationOfStrengthReport = lookup(
  `SELECT s.frame_operation_id FROM strength_reports r
     JOIN stations s ON s.id = r.station_id
    WHERE r.id = $1`,
);

/** Nur ein eingesetztes Fahrzeug; ein herausgelöstes gehört zu keinem Rahmeneinsatz mehr. */
export const frameOperationOfVehicle = lookup(
  "SELECT frame_operation_id FROM frame_operation_vehicles WHERE id = $1 AND released_at IS NULL",
);

/** Auch ein abgeschlossener Einsatz gehört weiter zu seinem Rahmeneinsatz. */
export const frameOperationOfIncident = lookup(
  "SELECT frame_operation_id FROM incidents WHERE id = $1",
);

export const frameOperationOfSection = lookup(
  "SELECT frame_operation_id FROM sections WHERE id = $1",
);

/** Ein Aufenthalt in einem Bereitstellungsraum (Spezifikation 19). */
export const frameOperationOfStagingStay = lookup(
  "SELECT frame_operation_id FROM staging_stays WHERE id = $1",
);

export const frameOperationOfPatientDevice = lookup(
  "SELECT frame_operation_id FROM patient_devices WHERE id = $1",
);

/** Ein UHS-Bereich (Spezifikation 22). */
export const frameOperationOfUhsSection = lookup(
  "SELECT frame_operation_id FROM uhs_sections WHERE id = $1",
);
