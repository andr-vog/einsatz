import { randomUUID } from "node:crypto";
import { incidentName } from "@/incidents/incident";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Crew } from "@/masterdata/master-data";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { appendEntry } from "@/server/journal/journal";
import { listOrganizationalUnits } from "@/server/masterdata/organizational-units";
import { activeVehicleTypeNames } from "@/server/masterdata/vehicle-types";
import { listVehicles, requireCrew } from "@/server/masterdata/vehicles";
import {
  assertObject,
  assertUuid,
  trimmedText,
  ValidationError,
} from "@/server/validation";
import {
  assignLocked,
  deployForeignVehicle,
  deployIn,
  type FrameOperationVehicle,
  lockDeployedByCallSign,
  lockDeployedVehicle,
  releaseLocked,
  returnToPoolLocked,
  setCrewLocked,
} from "@/server/vehicles/frame-operation-vehicles";
import { formatStrength } from "@/strength/strength";
import { atTime, closeOpenStay, type Departure } from "./stay-close";

/** Die Angaben der Annahme eines Fahrzeugs im Bereitstellungsraum. */
export interface ArrivalInput {
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
  /** ISO-Zeitpunkt des Eintreffens; ohne: jetzt. */
  arrivedAt: string | null;
  contactName: string | null;
  contactPhone: string | null;
  note: string | null;
}

/** Das Ziel eines Abgangs, wie Formulare es schicken. */
export type DepartureInput =
  | { kind: "einsatz"; incidentId: string }
  | { kind: "raum"; stationId: string }
  | { kind: "entlassen" }
  | { kind: "sonstiges"; note: string };

/** Ein Aufenthalt eines Fahrzeugs in einem Bereitstellungsraum. */
export interface StagingStay {
  id: string;
  stationId: string;
  /** Das eingesetzte Fahrzeug (`frame_operation_vehicles`). */
  vehicleId: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
  /** Ohne Eintrag in den Stammdaten. */
  foreign: boolean;
  arrivedAt: Date;
  contactName: string | null;
  contactPhone: string | null;
  note: string | null;
  acceptedBy: string;
  departedAt: Date | null;
  /** „an Einsatz 3“, „in BR Süd“, „entlassen“ oder der Freitext. */
  departure: string | null;
}

/** Ab so viel Zukunft gilt ein Zeitpunkt als vertippt. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

function optional(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  return trimmedText(value, field, max) || null;
}

function required(value: unknown, field: string, max: number): string {
  const text = trimmedText(value, field, max);
  if (!text) throw new ValidationError(`${field} fehlt.`);
  return text;
}

function requireTime(value: unknown, field: string): Date {
  if (value === null || value === undefined) return new Date();
  const date = new Date(String(value));
  if (typeof value !== "string" || Number.isNaN(date.getTime())) {
    throw new ValidationError(`Ungültiger Zeitpunkt (${field}).`);
  }
  if (date.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
    throw new ValidationError(`Der Zeitpunkt (${field}) liegt in der Zukunft.`);
  }
  return date;
}

function requireArrival(raw: unknown) {
  assertObject(raw, "Ungültige Annahme.");
  return {
    callSign: required(raw.callSign, "Der Funkrufname", 100),
    vehicleType: required(raw.vehicleType, "Die Fahrzeugart", 100),
    organizationalUnitName: optional(
      raw.organizationalUnitName,
      "Die Gliederung",
      200,
    ),
    crew: requireCrew(raw.crew),
    arrivedAt: requireTime(raw.arrivedAt, "Eintreffen"),
    contactName: optional(raw.contactName, "Der Ansprechpartner", 200),
    contactPhone: optional(raw.contactPhone, "Die Telefonnummer", 50),
    note: optional(raw.note, "Die Bemerkung", 2000),
  };
}

/** Eine Stelle der Art „Bereitstellungsraum“ dieses Rahmeneinsatzes. */
async function requireRoom(
  tx: Queryable,
  frameOperationId: string,
  stationId: string,
): Promise<{ id: string; name: string }> {
  assertUuid(stationId);
  const { rows } = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM stations
      WHERE id = $1 AND frame_operation_id = $2 AND kind = 'bereitstellungsraum'`,
    [stationId, frameOperationId],
  );
  if (!rows[0])
    throw new ValidationError("Bereitstellungsraum nicht gefunden.");
  return rows[0];
}

/**
 * Nimmt ein Fahrzeug im Bereitstellungsraum an (Spezifikation 19): Ist es
 * schon eingesetzt, gilt es nur als eingetroffen (aus einem Einsatz zurück in
 * den Pool); steht der Funkrufname in den Stammdaten, wird dieses Fahrzeug
 * eingesetzt; sonst ein Fremdfahrzeug. „RK 83/1 in BR Nord eingetroffen“
 * steht im ETB des Rahmeneinsatzes, Ansprechpartner und Telefon nur in der
 * Raumansicht.
 */
export async function acceptVehicle(
  db: Db,
  input: {
    frameOperationId: string;
    stationId: string;
    arrival: ArrivalInput;
    actor: string;
  },
): Promise<StagingStay> {
  assertUuid(input.frameOperationId);
  const arrival = requireArrival(input.arrival);
  try {
    return await db.transaction(async (tx) => {
      if (
        (await lockOpenFrameOperation(tx, input.frameOperationId)) !== "active"
      ) {
        throw new ValidationError(
          "Fahrzeuge lassen sich erst nach „Dienst eröffnen“ annehmen.",
        );
      }
      const room = await requireRoom(
        tx,
        input.frameOperationId,
        input.stationId,
      );
      const vehicle = await vehicleFor(
        tx,
        input.frameOperationId,
        arrival,
        input.actor,
      );
      const { rows: open } = await tx.query<{ name: string }>(
        `SELECT st.name FROM staging_stays s JOIN stations st ON st.id = s.station_id
          WHERE s.frame_operation_vehicle_id = $1 AND s.departed_at IS NULL`,
        [vehicle.id],
      );
      if (open[0]) {
        throw new ValidationError(
          `${vehicle.callSign} ist schon in ${open[0].name}.`,
        );
      }
      const id = randomUUID();
      await tx.query(
        `INSERT INTO staging_stays (id, frame_operation_id, station_id,
           frame_operation_vehicle_id, arrived_at, contact_name, contact_phone,
           note, accepted_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          input.frameOperationId,
          room.id,
          vehicle.id,
          arrival.arrivedAt,
          arrival.contactName,
          arrival.contactPhone,
          arrival.note,
          input.actor,
        ],
      );
      const text = `${vehicle.callSign} in ${room.name}${atTime(arrival.arrivedAt)} eingetroffen`;
      await appendEntry(tx, {
        frameOperationId: input.frameOperationId,
        text,
        type: "fahrzeug-angenommen",
        author: input.actor,
        route: NO_ROUTE,
      });
      await appendLogEntry(tx, {
        frameOperationId: input.frameOperationId,
        kind: "fahrzeug-angenommen",
        actor: input.actor,
        text:
          `${text}: ${vehicle.vehicleType}` +
          (vehicle.organizationalUnitName
            ? `, ${vehicle.organizationalUnitName}`
            : "") +
          `, Besatzung ${formatStrength(arrival.crew)}` +
          (vehicle.vehicleId ? "" : ", Fremdfahrzeug"),
      });
      return (await listStays(tx, input.frameOperationId, id))[0];
    });
  } catch (error) {
    // Hat ein gleichzeitiger Aufruf dasselbe Fahrzeug zuerst angenommen.
    if (isUniqueViolation(error)) {
      throw new ValidationError(
        `${arrival.callSign} ist schon eingesetzt oder angenommen.`,
      );
    }
    throw error;
  }
}

/** Das eingesetzte Fahrzeug zur Annahme: vorhanden, aus den Stammdaten oder fremd. */
async function vehicleFor(
  tx: Queryable,
  frameOperationId: string,
  arrival: ReturnType<typeof requireArrival>,
  actor: string,
): Promise<FrameOperationVehicle> {
  const deployed = await lockDeployedByCallSign(
    tx,
    frameOperationId,
    arrival.callSign,
  );
  if (deployed) {
    if (deployed.incidentId) await returnToPoolLocked(tx, deployed, actor);
    await setCrewLocked(tx, deployed, arrival.crew, actor);
    return { ...deployed, incidentId: null, crew: arrival.crew };
  }
  const { rows } = await tx.query<{ id: string }>(
    "SELECT id FROM vehicles WHERE lower(call_sign) = lower($1) AND active",
    [arrival.callSign],
  );
  if (rows[0]) {
    const vehicle = await deployIn(
      tx,
      { frameOperationId, vehicleId: rows[0].id, actor },
      { journal: false },
    );
    await setCrewLocked(tx, vehicle, arrival.crew, actor);
    return { ...vehicle, crew: arrival.crew };
  }
  return deployForeignVehicle(tx, {
    frameOperationId,
    callSign: arrival.callSign,
    vehicleType: arrival.vehicleType,
    organizationalUnitName: arrival.organizationalUnitName,
    crew: arrival.crew,
    actor,
  });
}

function requireDeparture(raw: unknown): DepartureInput {
  assertObject(raw, "Ungültiger Abgang.");
  switch (raw.kind) {
    case "einsatz":
      assertUuid(raw.incidentId);
      return { kind: "einsatz", incidentId: raw.incidentId };
    case "raum":
      assertUuid(raw.stationId);
      return { kind: "raum", stationId: raw.stationId };
    case "entlassen":
      return { kind: "entlassen" };
    case "sonstiges":
      return {
        kind: "sonstiges",
        note: required(raw.note, "Das Ziel", 500),
      };
    default:
      throw new ValidationError("Ungültiger Abgang.");
  }
}

/**
 * Erfasst den Abgang eines Fahrzeugs aus dem Bereitstellungsraum: an einen
 * Einsatz (weist es zu), in einen anderen Raum (nur Vermerk; der nimmt es
 * selbst an), entlassen (löst es aus dem Rahmeneinsatz) oder mit Freitext.
 * Liefert den Rahmeneinsatz.
 */
export async function departVehicle(
  db: Db,
  input: {
    stayId: string;
    departure: DepartureInput;
    departedAt: string | null;
    actor: string;
  },
): Promise<string> {
  assertUuid(input.stayId);
  const departure = requireDeparture(input.departure);
  const at = requireTime(input.departedAt, "Abgang");
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      frame_operation_vehicle_id: string;
      station_id: string;
      frame_operation_id: string;
      arrived_at: Date;
    }>(
      `SELECT frame_operation_vehicle_id, station_id, frame_operation_id, arrived_at
         FROM staging_stays WHERE id = $1`,
      [input.stayId],
    );
    const stay = rows[0];
    if (!stay) throw new ValidationError("Aufenthalt nicht gefunden.");
    const vehicle = await lockDeployedVehicle(
      tx,
      stay.frame_operation_vehicle_id,
    );
    const { rows: still } = await tx.query(
      "SELECT 1 FROM staging_stays WHERE id = $1 AND departed_at IS NULL FOR UPDATE",
      [input.stayId],
    );
    if (!still[0]) {
      throw new ValidationError(
        `${vehicle.callSign} hat den Raum schon verlassen.`,
      );
    }
    if (at.getTime() < new Date(stay.arrived_at).getTime()) {
      throw new ValidationError("Der Abgang liegt vor dem Eintreffen.");
    }
    const close = (resolved: Departure) =>
      closeOpenStay(tx, {
        vehicle,
        departure: resolved,
        at,
        actor: input.actor,
      });
    switch (departure.kind) {
      case "einsatz": {
        const { rows: incidents } = await tx.query<{ number: number }>(
          "SELECT number FROM incidents WHERE id = $1 AND frame_operation_id = $2",
          [departure.incidentId, stay.frame_operation_id],
        );
        if (!incidents[0]) throw new ValidationError("Einsatz nicht gefunden.");
        await close({
          kind: "einsatz",
          incidentId: departure.incidentId,
          incidentNumber: incidents[0].number,
        });
        await assignLocked(tx, vehicle, departure.incidentId, input.actor);
        break;
      }
      case "raum": {
        if (departure.stationId === stay.station_id) {
          throw new ValidationError("Das ist derselbe Raum.");
        }
        const room = await requireRoom(
          tx,
          stay.frame_operation_id,
          departure.stationId,
        );
        await close({
          kind: "raum",
          stationId: room.id,
          stationName: room.name,
        });
        break;
      }
      case "entlassen":
        if (vehicle.incidentId) {
          throw new ValidationError(
            `${vehicle.callSign} ist einem Einsatz zugewiesen – erst zurück in den Pool.`,
          );
        }
        await close({ kind: "entlassen" });
        await releaseLocked(tx, vehicle, input.actor, { journal: false });
        break;
      case "sonstiges":
        await close({ kind: "sonstiges", note: departure.note });
        break;
    }
    return stay.frame_operation_id;
  });
}

interface StayRow {
  id: string;
  station_id: string;
  frame_operation_vehicle_id: string;
  call_sign: string;
  vehicle_type: string;
  organizational_unit_name: string | null;
  leaders: number;
  sub_leaders: number;
  crew: number;
  vehicle_id: string | null;
  arrived_at: Date;
  contact_name: string | null;
  contact_phone: string | null;
  note: string | null;
  accepted_by: string;
  departed_at: Date | null;
  departure_kind: Departure["kind"] | null;
  incident_number: number | null;
  departure_station_name: string | null;
  departure_note: string | null;
}

function departureLabel(row: StayRow): string | null {
  switch (row.departure_kind) {
    case "einsatz":
      return `an ${incidentName(row.incident_number as number)}`;
    case "raum":
      return `in ${row.departure_station_name}`;
    case "entlassen":
      return "entlassen";
    case "sonstiges":
      return row.departure_note;
    default:
      return null;
  }
}

async function listStays(
  db: Queryable,
  frameOperationId: string,
  stayId?: string,
): Promise<StagingStay[]> {
  const { rows } = await db.query<StayRow>(
    `SELECT s.id, s.station_id, s.frame_operation_vehicle_id, v.call_sign,
            v.vehicle_type, v.organizational_unit_name, v.leaders, v.sub_leaders,
            v.crew, v.vehicle_id, s.arrived_at, s.contact_name, s.contact_phone,
            s.note, s.accepted_by, s.departed_at, s.departure_kind,
            i.number AS incident_number, ds.name AS departure_station_name,
            s.departure_note
       FROM staging_stays s
       JOIN frame_operation_vehicles v ON v.id = s.frame_operation_vehicle_id
       LEFT JOIN incidents i ON i.id = s.departure_incident_id
       LEFT JOIN stations ds ON ds.id = s.departure_station_id
      WHERE s.frame_operation_id = $1 AND ($2::uuid IS NULL OR s.id = $2)
      ORDER BY s.arrived_at, s.id`,
    [frameOperationId, stayId ?? null],
  );
  return rows.map((row) => ({
    id: row.id,
    stationId: row.station_id,
    vehicleId: row.frame_operation_vehicle_id,
    callSign: row.call_sign,
    vehicleType: row.vehicle_type,
    organizationalUnitName: row.organizational_unit_name,
    crew: {
      leaders: row.leaders,
      subLeaders: row.sub_leaders,
      crew: row.crew,
    },
    foreign: row.vehicle_id === null,
    arrivedAt: new Date(row.arrived_at),
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    note: row.note,
    acceptedBy: row.accepted_by,
    departedAt: row.departed_at ? new Date(row.departed_at) : null,
    departure: departureLabel(row),
  }));
}

/** Alle Aufenthalte in den Bereitstellungsräumen eines Rahmeneinsatzes. */
export function listStagingStays(
  db: Queryable,
  frameOperationId: string,
): Promise<StagingStay[]> {
  assertUuid(frameOperationId);
  return listStays(db, frameOperationId);
}

/** Was die Annahme vorschlägt: Fahrzeugarten, Fahrzeuge und Gliederungen der Stammdaten. */
export async function arrivalChoices(db: Queryable): Promise<{
  vehicleTypes: string[];
  knownVehicles: {
    callSign: string;
    vehicleType: string;
    organizationalUnitName: string | null;
    crew: Crew;
  }[];
  organizationalUnitNames: string[];
}> {
  const units = await listOrganizationalUnits(db);
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  return {
    vehicleTypes: await activeVehicleTypeNames(db),
    knownVehicles: (await listVehicles(db))
      .filter((v) => v.active)
      .map((v) => ({
        callSign: v.callSign,
        vehicleType: v.vehicleType,
        organizationalUnitName: v.organizationalUnitId
          ? (unitName.get(v.organizationalUnitId) ?? null)
          : null,
        crew: v.defaultCrew,
      })),
    organizationalUnitNames: units.filter((u) => u.active).map((u) => u.name),
  };
}

/** Ein Aufenthalt für die Oberfläche: Zeiten als ISO-Text. */
export function stayView(stay: StagingStay) {
  return {
    id: stay.id,
    stationId: stay.stationId,
    callSign: stay.callSign,
    vehicleType: stay.vehicleType,
    organizationalUnitName: stay.organizationalUnitName,
    crew: stay.crew,
    foreign: stay.foreign,
    arrivedAt: stay.arrivedAt.toISOString(),
    contactName: stay.contactName,
    contactPhone: stay.contactPhone,
    note: stay.note,
    departedAt: stay.departedAt?.toISOString() ?? null,
    departure: stay.departure,
  };
}
