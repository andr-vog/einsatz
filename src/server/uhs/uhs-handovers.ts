import { incidentLabel } from "@/incidents/incident";
import type { Queryable } from "@/server/db/db";
import type { PatientDevice } from "@/server/patient-records/patient-devices";
import { deviceActor } from "@/server/patient-records/patient-devices";
import { assertUuid, ValidationError } from "@/server/validation";

/**
 * Einsätze, die die Einsatzleitung mit „an UHS übergeben“ beendet hat
 * (Andreas, 06.12.2026): Die UHS sieht sie unter „Angekündigt“, bis ein
 * UHS-Gerät dieser UHS sie als erledigt markiert. Nur Einsatz und
 * Fahrzeuge, keine Patientendaten.
 */
export interface HandedIncident {
  id: string;
  /** „E 3“. */
  label: string;
  title: string;
  stationId: string;
  /** Die Fahrzeuge, die ihm beim Abschluss zugewiesen waren. */
  vehicles: string | null;
  handedAt: Date;
}

export const HANDOVER_NOT_FOUND = "Diese Übergabe gibt es hier nicht.";

/** Die offenen Übergaben eines Rahmeneinsatzes, je UHS oder für eine. */
export async function listHandedIncidents(
  db: Queryable,
  frameOperationId: string,
  stationId: string | null = null,
): Promise<HandedIncident[]> {
  assertUuid(frameOperationId);
  if (stationId !== null) assertUuid(stationId);
  const { rows } = await db.query<{
    id: string;
    number: number;
    title: string;
    handed_to_station_id: string;
    handed_vehicles: string | null;
    closed_at: Date | string;
  }>(
    `SELECT id, number, title, handed_to_station_id, handed_vehicles, closed_at
       FROM incidents
      WHERE frame_operation_id = $1 AND handed_to_station_id IS NOT NULL
        AND uhs_done_at IS NULL
        AND ($2::uuid IS NULL OR handed_to_station_id = $2)
      ORDER BY closed_at, number`,
    [frameOperationId, stationId],
  );
  return rows.map((r) => ({
    id: r.id,
    label: incidentLabel(r.number),
    title: r.title,
    stationId: r.handed_to_station_id,
    vehicles: r.handed_vehicles,
    handedAt: new Date(r.closed_at),
  }));
}

/** Ein UHS-Gerät markiert eine Übergabe an seine UHS als erledigt. */
export async function finishHandedIncident(
  db: Queryable,
  device: PatientDevice,
  incidentId: string,
): Promise<void> {
  assertUuid(incidentId);
  if (device.kind !== "uhs" || device.stationId === null || device.locked) {
    throw new ValidationError(HANDOVER_NOT_FOUND);
  }
  const { rows } = await db.query(
    `UPDATE incidents SET uhs_done_at = clock_timestamp(), uhs_done_by = $3
      WHERE id = $1 AND handed_to_station_id = $2 AND uhs_done_at IS NULL
      RETURNING id`,
    [incidentId, device.stationId, deviceActor(device)],
  );
  if (rows.length === 0) throw new ValidationError(HANDOVER_NOT_FOUND);
}
