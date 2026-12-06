import { FMS_STATES } from "@/vehicles/fms";
import type {
  DashboardIncident,
  DashboardJournalEntry,
  DashboardVehicle,
} from "./data";
import type {
  IncidentsSettings,
  JournalSettings,
  StatusSettings,
  VehiclesSettings,
} from "./layout";

/**
 * Was ein Baustein aus den Daten des Rahmeneinsatzes zeigt (Spezifikation
 * 23): reine Auswahl und Sortierung nach seinen Einstellungen.
 */

const fmsOrder = (status: number) =>
  (FMS_STATES as readonly number[]).indexOf(status);

const byCallSign = (a: DashboardVehicle, b: DashboardVehicle) =>
  a.callSign.localeCompare(b.callSign, "de", { numeric: true });

const sameText = (a: string | null, b: string) =>
  (a ?? "").trim().toLocaleLowerCase("de") === b.trim().toLocaleLowerCase("de");

/** Die Fahrzeuge eines Bausteins „Fahrzeuge“; Sprechwünsche stehen bei Sortierung nach Status vorn. */
export function vehiclesToShow(
  vehicles: readonly DashboardVehicle[],
  settings: VehiclesSettings,
): DashboardVehicle[] {
  return vehicles
    .filter((v) =>
      settings.show === "pool"
        ? v.incidentNumber === null
        : settings.show === "einsatz"
          ? v.incidentNumber !== null
          : true,
    )
    .filter(
      (v) =>
        settings.states.length === 0 ||
        (settings.states as readonly number[]).includes(v.status),
    )
    .filter(
      (v) =>
        !settings.organizationalUnit ||
        sameText(v.organizationalUnitName, settings.organizationalUnit),
    )
    .filter(
      (v) =>
        !settings.vehicleType || sameText(v.vehicleType, settings.vehicleType),
    )
    .sort((a, b) =>
      settings.sort === "funkrufname"
        ? byCallSign(a, b)
        : Number(b.speechRequest !== null) - Number(a.speechRequest !== null) ||
          fmsOrder(a.status) - fmsOrder(b.status) ||
          byCallSign(a, b),
    );
}

export interface StatusCount {
  status: number;
  vehicles: number;
}

/**
 * Die Zahlen eines Bausteins „Statusübersicht“: ohne Auswahl jeder
 * vorkommende Status, mit Auswahl genau die gewählten (auch mit 0), in
 * FMS-Reihenfolge; dazu die offenen Sprechwünsche.
 */
export function statusCounts(
  vehicles: readonly DashboardVehicle[],
  settings: StatusSettings,
): { rows: StatusCount[]; speechRequests: number; total: number } {
  const count = (status: number) =>
    vehicles.filter((v) => v.status === status).length;
  const states =
    settings.states.length > 0
      ? (settings.states as readonly number[])
      : (FMS_STATES as readonly number[]).filter((s) => count(s) > 0);
  return {
    rows: [...states]
      .sort((a, b) => fmsOrder(a) - fmsOrder(b))
      .map((status) => ({ status, vehicles: count(status) })),
    speechRequests: vehicles.filter((v) => v.speechRequest !== null).length,
    total: vehicles.length,
  };
}

const HOUR = 60 * 60 * 1000;

/**
 * Die Einsätze eines Bausteins „Einsätze“: offene nach Nummer, dahinter
 * abgeschlossene der letzten Stunden, jüngste zuerst.
 */
export function incidentsToShow(
  incidents: readonly DashboardIncident[],
  settings: IncidentsSettings,
  now: number,
): DashboardIncident[] {
  const inSection = incidents.filter(
    (i) => !settings.section || sameText(i.sectionName, settings.section),
  );
  const open = inSection
    .filter((i) => i.closedAt === null)
    .sort((a, b) => a.number - b.number);
  const closed = inSection
    .filter(
      (i) =>
        i.closedAt !== null &&
        settings.closedHours > 0 &&
        now - Date.parse(i.closedAt) <= settings.closedHours * HOUR,
    )
    .sort(
      (a, b) => Date.parse(b.closedAt ?? "") - Date.parse(a.closedAt ?? ""),
    );
  return [...open, ...closed];
}

/** Die Einträge eines Bausteins „ETB“, neueste zuerst (wie geliefert). */
export function journalToShow(
  journal: readonly DashboardJournalEntry[],
  settings: JournalSettings,
): DashboardJournalEntry[] {
  return journal
    .filter((e) =>
      settings.show === "manuell"
        ? e.manual
        : settings.show === "funk"
          ? sameText(e.channel, "Funk")
          : true,
    )
    .slice(0, settings.count);
}

/** Wie lange etwas her ist, kurz: „5 min“, „2 h 05“, „1 d 3 h“; nie negativ. */
export function formatAge(since: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

/** Ein Einsatz gilt als neu, solange er jünger ist als das (hervorgehoben). */
export const NEW_INCIDENT_MS = 2 * 60 * 1000;

export const isNewIncident = (incident: DashboardIncident, now: number) =>
  incident.closedAt === null &&
  now - Date.parse(incident.openedAt) < NEW_INCIDENT_MS;
