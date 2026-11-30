import { incidentLabel } from "@/incidents/incident";
import { entryNumberLabel } from "@/journal/entry-number";
import type { EntryRoute } from "@/journal/entry-route";
import type { JournalEntryType } from "@/journal/entry-type";
import type { Queryable } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  type FrameOperationKind,
  getFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { listIncidents } from "@/server/incidents/incidents";
import {
  type JournalEntry,
  type JournalEntryState,
  listEntries,
  listIncidentEntriesOf,
} from "@/server/journal/journal";
import { listSections } from "@/server/sections/sections";
import { ValidationError } from "@/server/validation";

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
  revisions: ArchiveRevision[];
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

/** Alles, was ins Archiv eines abgeschlossenen Rahmeneinsatzes geht. */
export interface ArchiveContent {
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
  log: { occurredAt: Date; actor: string | null; text: string }[];
}

/**
 * Lädt, was ins Archiv eines abgeschlossenen Rahmeneinsatzes geht; einen
 * offenen weist sie ab, denn sein ETB ist noch nicht fertig.
 */
export async function loadArchiveContent(
  db: Queryable,
  frameOperationId: string,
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
    revisions: entry.revisions,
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
  return {
    name: frameOperation.name,
    description: frameOperation.description,
    kind: frameOperation.kind,
    startedAt: frameOperation.startedAt,
    closedAt: closing?.closed_at ?? null,
    closedBy: closing?.closed_by ?? null,
    journal,
    incidents,
    log: (await listLogEntries(db, frameOperationId)).map((e) => ({
      occurredAt: e.occurredAt,
      actor: e.actor,
      text: e.text,
    })),
  };
}
