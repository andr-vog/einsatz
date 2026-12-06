import type { Crew } from "@/masterdata/master-data";
import type { StrengthCounts } from "@/strength/strength";

/**
 * Was die Bausteine eines Dashboards von einem Rahmeneinsatz zeigen
 * (Spezifikation 23), in einem Abruf für alle Bausteine und nur mit Daten,
 * die über die Leitung dürfen: Zeitpunkte als ISO-Text, keine
 * Gesundheitsdaten, Patienten nur als Zahlen.
 */
export interface DashboardData {
  frameOperation: {
    id: string;
    number: string;
    name: string;
    status: "planned" | "active" | "closed";
    exercise: boolean;
    /** In der Vorbereitung die Anlage, sonst die Eröffnung. */
    startedAt: string;
  };
  vehicles: DashboardVehicle[];
  incidents: DashboardIncident[];
  strength: DashboardStrength;
  /** Nur Zahlen; null, wenn das Patientenprotokoll aus ist oder der Rahmeneinsatz nicht läuft. */
  patients: DashboardPatients | null;
  /** Die jüngsten ETB-Einträge, neueste zuerst. */
  journal: DashboardJournalEntry[];
}

export interface DashboardVehicle {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitName: string | null;
  crew: Crew;
  status: number;
  statusChangedAt: string;
  speechRequest: number | null;
  /** „E 3“ des Einsatzes, dem es zugewiesen ist; ohne ist es im Pool. */
  incidentNumber: number | null;
  /** Der Bereitstellungsraum, in dem es gerade steht. */
  stagingRoomName: string | null;
  foreign: boolean;
}

export interface DashboardIncident {
  id: string;
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  sectionName: string | null;
  callSigns: string[];
  /** Gemeldet (Alter des Einsatzes) und angelegt (neu hervorgehoben). */
  reportedAt: string;
  openedAt: string;
  closedAt: string | null;
  /** Offene Patientenprotokolle am Einsatz. */
  patients: number;
}

export interface DashboardStrength {
  total: StrengthCounts & {
    stationCount: number;
    oldestReportedAt: string | null;
  };
  stations: {
    name: string;
    /** Die letzte gültige Meldung; null, wenn die Stelle noch nichts gemeldet hat. */
    latest: (StrengthCounts & { reportedAt: string }) | null;
  }[];
}

export interface DashboardPatients {
  /** Offene Protokolle, also Patienten in Versorgung. */
  open: number;
  total: number;
  /** Offene Protokolle ohne Einsatz. */
  withoutIncident: number;
}

export interface DashboardJournalEntry {
  id: string;
  numberLabel: string;
  createdAt: string;
  text: string;
  manual: boolean;
  annulled: boolean;
  author: string | null;
  sender: string | null;
  recipient: string | null;
  channel: string | null;
}
