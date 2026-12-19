import { incidentLabel } from "@/incidents/incident";
import { entryNumberLabel } from "@/journal/entry-number";
import type { EntryRoute } from "@/journal/entry-route";
import type { JournalEntryType } from "@/journal/entry-type";
import type { Queryable } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  type FrameOperation,
  type FrameOperationKind,
  getFrameOperation,
} from "@/server/frame-operations/frame-operations";
import {
  type AssignmentRecord,
  assignmentHistory,
} from "@/server/helfer/assignments";
import { listIncidents } from "@/server/incidents/incidents";
import {
  type JournalEntry,
  type JournalEntryState,
  listEntries,
  listIncidentEntriesOf,
} from "@/server/journal/journal";
import { uhsArchiveFigures } from "@/server/patient-records/placements";
import { listSections } from "@/server/sections/sections";
import {
  listStagingStays,
  type StagingStay,
} from "@/server/staging/staging-stays";
import { listStations, type Station } from "@/server/strength/stations";
import { listTracks } from "@/server/tracks/track-points";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import { ValidationError } from "@/server/validation";
import type { Track } from "@/tracks/track";

/** Eine frühere Fassung eines ETB-Eintrags, wie sie im Archiv steht. */
export interface ArchiveRevision extends EntryRoute {
  text: string;
  author: string | null;
  createdAt: Date;
}

/** Ein ETB-Eintrag, wie er im Archiv steht: mit der Nummer, die er zeigt. */
export interface ArchiveEntry extends EntryRoute {
  number: string;
  createdAt: Date;
  type: JournalEntryType;
  state: JournalEntryState;
  author: string | null;
  text: string;
  editedAt: Date | null;
  annulledAt: Date | null;
  annulledBy: string | null;
  revisions: ArchiveRevision[];
  /** Offline auf dem Gerät erfasst (Uhr des Geräts); sonst null. */
  recordedAt: Date | null;
  /** Erst nach dem Abschluss nachgetragen (Nachtrag nach Abschluss). */
  afterClose: boolean;
}

/** Der Kopf eines Einsatzes im Archiv, mit seinem ETB. */
export interface ArchiveIncident {
  /** „E 3“. */
  label: string;
  title: string;
  keyword: string | null;
  address: string | null;
  reporter: string | null;
  section: string | null;
  reportedAt: Date;
  openedAt: Date;
  openedBy: string | null;
  closedAt: Date | null;
  closedBy: string | null;
  /** Im Einzeleinsatz leer: Seine Einträge stehen im gemeinsamen ETB. */
  journal: ArchiveEntry[];
}

/** Ein Aufenthalt in einem Bereitstellungsraum, wie er im Archiv steht. */
export type ArchiveStay = Pick<
  StagingStay,
  | "callSign"
  | "vehicleType"
  | "organizationalUnitName"
  | "crew"
  | "foreign"
  | "arrivedAt"
  | "acceptedBy"
  | "contactName"
  | "contactPhone"
  | "note"
  | "departedAt"
  | "departure"
>;

/** Ein Bereitstellungsraum mit allen Aufenthalten, nach dem Eintreffen. */
export interface ArchiveStagingRoom {
  name: string;
  stays: ArchiveStay[];
}

/** Eine UHS mit Bereichen und Kennzahlen, ohne Patientendaten (Spezifikation 22). */
export interface ArchiveUhs {
  name: string;
  /** Wie viele Patienten sie geführt hat. */
  patients: number;
  sections: {
    name: string;
    places: number | null;
    /** Die höchste Zahl gleichzeitig darin liegender Patienten. */
    highest: number;
    retired: boolean;
  }[];
}

/** Alles, was ins Archiv eines abgeschlossenen Rahmeneinsatzes geht. */
export interface ArchiveContent {
  /** „2026-014“. */
  number: string;
  name: string;
  description: string | null;
  kind: FrameOperationKind;
  startedAt: Date;
  /** Null nur bei einem vor dem Archiv abgeschlossenen ohne Abschlusseintrag. */
  closedAt: Date | null;
  closedBy: string | null;
  /**
   * Das ETB des Rahmeneinsatzes; im Einzeleinsatz das gemeinsame ETB aus
   * Rahmen-ETB und dem seines Einsatzes, nach der Zeit.
   */
  journal: ArchiveEntry[];
  incidents: ArchiveIncident[];
  /** In der Reihenfolge der Stellen; leer ohne Bereitstellungsraum. */
  stagingRooms: ArchiveStagingRoom[];
  /** In der Reihenfolge der Stellen; leer ohne UHS oder Patientenprotokoll. */
  uhs: ArchiveUhs[];
  /** Die Fahrzeugspuren, nach Bezeichnung; leer ohne Traccar. */
  tracks: Track[];
  /** Alle Einteilungen, auch beendete, nach Beginn (Spezifikation 24). */
  assignments: AssignmentRecord[];
  log: { occurredAt: Date; actor: string | null; text: string }[];
}

/**
 * Lädt, was ins Archiv eines abgeschlossenen Rahmeneinsatzes geht; einen
 * offenen weist sie ab, denn sein ETB ist noch nicht fertig.
 */
export async function loadArchiveContent(
  db: Queryable,
  frameOperationId: string,
  /** Die Patienten-Datenbank für die Kennzahlen der UHS; ohne keine. */
  pdb: Queryable | null = null,
): Promise<ArchiveContent> {
  const frameOperation = await getFrameOperation(db, frameOperationId);
  if (!frameOperation) {
    throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  }
  if (frameOperation.status !== "closed" || frameOperation.notConducted) {
    throw new ValidationError(
      "Ein Archiv gibt es nur für einen abgeschlossenen Rahmeneinsatz.",
    );
  }
  return collectContent(db, frameOperation, true, pdb);
}

/**
 * Lädt den Zwischenstand eines laufenden Rahmeneinsatzes: dasselbe wie das
 * Archiv, aber ohne technisches Einsatzprotokoll, denn er ist für den
 * Rückfall auf Papier und für jeden gedacht, der das ETB lesen darf.
 */
export async function loadInterimContent(
  db: Queryable,
  frameOperationId: string,
  pdb: Queryable | null = null,
): Promise<ArchiveContent> {
  const frameOperation = await getFrameOperation(db, frameOperationId);
  if (!frameOperation) {
    throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  }
  if (frameOperation.status !== "active") {
    throw new ValidationError(
      "Einen Zwischenstand gibt es nur für einen laufenden Rahmeneinsatz.",
    );
  }
  return collectContent(db, frameOperation, false, pdb);
}

async function collectContent(
  db: Queryable,
  frameOperation: FrameOperation,
  withLog: boolean,
  pdb: Queryable | null,
): Promise<ArchiveContent> {
  const frameOperationId = frameOperation.id;
  const {
    rows: [closing],
  } = await db.query<{ closed_at: Date | null; closed_by: string | null }>(
    "SELECT closed_at, closed_by FROM frame_operations WHERE id = $1",
    [frameOperationId],
  );
  const toArchiveEntry = (entry: JournalEntry): ArchiveEntry => ({
    number: entryNumberLabel(entry, frameOperation),
    createdAt: entry.createdAt,
    type: entry.type,
    state: entry.state,
    author: entry.author,
    text: entry.text,
    sender: entry.sender,
    recipient: entry.recipient,
    channel: entry.channel,
    editedAt: entry.editedAt,
    annulledAt: entry.annulledAt,
    annulledBy: entry.annulledBy,
    revisions: entry.revisions,
    recordedAt: entry.recordedAt,
    afterClose: entry.afterClose,
  });
  const single = frameOperation.kind === "single";
  const sections = new Map(
    (await listSections(db, frameOperationId)).map((s) => [s.id, s.name]),
  );
  const incidentEntries = await listIncidentEntriesOf(db, frameOperationId);
  const incidents = (await listIncidents(db, frameOperationId)).map(
    (incident): ArchiveIncident => ({
      label: incidentLabel(incident.number),
      title: incident.title,
      keyword: incident.keyword,
      address: incident.address,
      reporter: incident.reporter,
      section: incident.sectionId
        ? (sections.get(incident.sectionId) ?? null)
        : null,
      reportedAt: incident.reportedAt,
      openedAt: incident.openedAt,
      openedBy: incident.openedBy,
      closedAt: incident.closedAt,
      closedBy: incident.closedBy,
      journal: single
        ? []
        : incidentEntries
            .filter((e) => e.incidentId === incident.id)
            .map(toArchiveEntry),
    }),
  );
  const frameEntries = await listEntries(db, frameOperationId);
  const journal = single
    ? [...frameEntries, ...incidentEntries]
        .map((entry, index) => ({ entry, index }))
        .sort(
          (a, b) =>
            a.entry.createdAt.getTime() - b.entry.createdAt.getTime() ||
            a.index - b.index,
        )
        .map(({ entry }) => toArchiveEntry(entry))
    : frameEntries.map(toArchiveEntry);
  const stays = await listStagingStays(db, frameOperationId);
  const stations = await listStations(db, frameOperationId);
  const stagingRooms = stations
    .filter((station) => station.kind === "bereitstellungsraum")
    .map(
      (room): ArchiveStagingRoom => ({
        name: room.name,
        stays: stays
          .filter((stay) => stay.stationId === room.id)
          .map((stay) => ({
            callSign: stay.callSign,
            vehicleType: stay.vehicleType,
            organizationalUnitName: stay.organizationalUnitName,
            crew: stay.crew,
            foreign: stay.foreign,
            arrivedAt: stay.arrivedAt,
            acceptedBy: stay.acceptedBy,
            contactName: stay.contactName,
            contactPhone: stay.contactPhone,
            note: stay.note,
            departedAt: stay.departedAt,
            departure: stay.departure,
          })),
      }),
    );
  const uhs = await archiveUhs(db, pdb, frameOperationId, stations);
  return {
    number: frameOperation.number,
    name: frameOperation.name,
    description: frameOperation.description,
    kind: frameOperation.kind,
    startedAt: frameOperation.startedAt,
    closedAt: closing?.closed_at ?? null,
    closedBy: closing?.closed_by ?? null,
    journal,
    incidents,
    stagingRooms,
    uhs,
    tracks: await listTracks(db, frameOperationId),
    assignments: await assignmentHistory(db, frameOperationId),
    log: withLog
      ? (await listLogEntries(db, frameOperationId)).map((e) => ({
          occurredAt: e.occurredAt,
          actor: e.actor,
          text: e.text,
        }))
      : [],
  };
}

/**
 * Je UHS ihre Bereiche mit der höchsten Belegung und die Zahl ihrer
 * Patienten. Ein stillgelegter Bereich nur, wenn je jemand darin lag.
 */
async function archiveUhs(
  db: Queryable,
  pdb: Queryable | null,
  frameOperationId: string,
  stations: Station[],
): Promise<ArchiveUhs[]> {
  const uhsStations = stations.filter((s) => s.kind === "uhs");
  if (!pdb || uhsStations.length === 0) return [];
  const sections = await listUhsSections(db, frameOperationId, {
    includeRetired: true,
  });
  const figures = await uhsArchiveFigures(pdb, frameOperationId);
  return uhsStations.map((station) => {
    const figure = figures.find((f) => f.stationId === station.id);
    return {
      name: station.name,
      patients: figure?.patients ?? 0,
      sections: sections
        .filter((s) => s.stationId === station.id)
        .map((s) => ({
          name: s.name,
          places: s.places,
          highest: figure?.highest[s.id] ?? 0,
          retired: s.retired,
        }))
        .filter((s) => !s.retired || s.highest > 0),
    };
  });
}
