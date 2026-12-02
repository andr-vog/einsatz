import { incidentName } from "@/incidents/incident";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { appendEntry } from "@/server/journal/journal";
import { berlinTimeOfDay } from "@/strength/strength";

/** Wohin ein Fahrzeug den Bereitstellungsraum verlässt (Spezifikation 19). */
export type Departure =
  | { kind: "einsatz"; incidentId: string; incidentNumber: number }
  | { kind: "raum"; stationId: string; stationName: string }
  | { kind: "entlassen" }
  | { kind: "sonstiges"; note: string };

/** Ab dieser Abweichung von „jetzt“ nennt der ETB-Eintrag die Uhrzeit. */
const OWN_TIME_MS = 60_000;

/** „ um 14:05“, wenn `at` nicht „jetzt“ ist; sonst nichts. */
export function atTime(at: Date): string {
  return Math.abs(Date.now() - at.getTime()) >= OWN_TIME_MS
    ? ` um ${berlinTimeOfDay(at)}`
    : "";
}

function departureText(departure: Departure): string {
  switch (departure.kind) {
    case "einsatz":
      return `, an ${incidentName(departure.incidentNumber)}`;
    case "raum":
      return `, in ${departure.stationName}`;
    case "entlassen":
      return ", entlassen";
    case "sonstiges":
      return `: ${departure.note}`;
  }
}

/**
 * Beendet den offenen Aufenthalt eines Fahrzeugs in einem
 * Bereitstellungsraum, falls es einen gibt: „RK 83/1 hat BR Nord verlassen,
 * an Einsatz 3“ ins ETB des Rahmeneinsatzes und ins technische Protokoll.
 * Liefert, ob es einen gab. Der Rahmeneinsatz ist vom Aufrufer gesperrt.
 */
export async function closeOpenStay(
  tx: Queryable,
  input: {
    vehicle: { id: string; frameOperationId: string; callSign: string };
    departure: Departure;
    at?: Date;
    actor: string;
  },
): Promise<boolean> {
  const at = input.at ?? new Date();
  const { departure } = input;
  const { rows } = await tx.query<{ id: string; station_name: string }>(
    `UPDATE staging_stays s
        SET departed_at = GREATEST($2::timestamptz, s.arrived_at),
            -- GREATEST: eine Zuweisung „jetzt“ kurz nach einem Eintreffen mit
            -- eigener, späterer Zeit; den eigenen Abgang prüft departVehicle.
            departure_kind = $3,
            departure_incident_id = $4,
            departure_station_id = $5,
            departure_note = $6,
            departed_by = $7
       FROM stations st
      WHERE s.frame_operation_vehicle_id = $1 AND s.departed_at IS NULL
        AND st.id = s.station_id
      RETURNING s.id, st.name AS station_name`,
    [
      input.vehicle.id,
      at,
      departure.kind,
      departure.kind === "einsatz" ? departure.incidentId : null,
      departure.kind === "raum" ? departure.stationId : null,
      departure.kind === "sonstiges" ? departure.note : null,
      input.actor,
    ],
  );
  const stay = rows[0];
  if (!stay) return false;
  const text =
    `${input.vehicle.callSign} hat ${stay.station_name}${atTime(at)} verlassen` +
    departureText(departure);
  await appendEntry(tx, {
    frameOperationId: input.vehicle.frameOperationId,
    text,
    type: "fahrzeug-abgegangen",
    author: input.actor,
    route: NO_ROUTE,
  });
  await appendLogEntry(tx, {
    frameOperationId: input.vehicle.frameOperationId,
    kind: "fahrzeug-abgegangen",
    actor: input.actor,
    text,
  });
  return true;
}
