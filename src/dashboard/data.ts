import type { StatefulSymbol } from "@/map/placed-symbols";
import type {
  RenderedArea,
  RenderedImageOverlay,
  RenderedKmlOverlay,
} from "@/map/SituationMap";
import type { MapView } from "@/map/view";
import type { Crew } from "@/masterdata/master-data";
import type { StrengthCounts } from "@/strength/strength";
import type { UhsStationOccupancy } from "@/uhs/uhs-section";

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
  /** Je UHS die Belegung in Zahlen; leer ohne Patientenprotokoll oder wenn der Rahmeneinsatz nicht läuft. */
  uhs: UhsStationOccupancy[];
  /** Je Bereitstellungsraum die Fahrzeuge, die gerade dort stehen. */
  stagingRooms: DashboardStagingRoom[];
  /** Die Notiz des Rahmeneinsatzes; null, solange keiner eine geschrieben hat. */
  note: DashboardNote | null;
  /** Was die Lagekarte zeigt, wie im Hauptfenster ohne Bearbeiten. */
  map: DashboardMap;
}

export interface DashboardStagingRoom {
  name: string;
  /** Die Fahrzeuge im Raum (IDs aus `vehicles`), zuerst angekommen zuerst. */
  vehicles: { vehicleId: string; arrivedAt: string }[];
}

export interface DashboardNote {
  text: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DashboardMap {
  tileUrl: string;
  frameOperationDefaultView: MapView | null;
  organizationDefaultView: MapView | null;
  symbols: StatefulSymbol[];
  areas: RenderedArea[];
  kmlOverlays: RenderedKmlOverlay[];
  imageOverlays: RenderedImageOverlay[];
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
