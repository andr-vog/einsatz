import type { Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";

type OperationOf = (db: Queryable) => Promise<string | null>;

/** Der Einsatz eines Objekts über eine Abfrage, die zu `id` die Einsatz-ID liefert. */
const lookup =
  (sql: string) =>
  (id: string): OperationOf =>
  async (db) => {
    if (typeof id !== "string" || !isUuid(id)) return null;
    const { rows } = await db.query<{ operation_id: string }>(sql, [id]);
    return rows[0]?.operation_id ?? null;
  };

export const operationOfEntry = lookup(
  "SELECT operation_id FROM journal_entries WHERE id = $1",
);

export const operationOfStation = lookup(
  "SELECT operation_id FROM stations WHERE id = $1",
);

export const operationOfStrengthReport = lookup(
  `SELECT s.operation_id FROM strength_reports r
     JOIN stations s ON s.id = r.station_id
    WHERE r.id = $1`,
);

/** Nur ein eingesetztes Fahrzeug; ein herausgelöstes gehört zu keinem Einsatz mehr. */
export const operationOfVehicle = lookup(
  "SELECT operation_id FROM operation_vehicles WHERE id = $1 AND released_at IS NULL",
);
