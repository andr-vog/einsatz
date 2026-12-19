import { randomUUID } from "node:crypto";
import type { DeviceEntryInput } from "@/journal/device-entry";
import type { EntryContent, EntryRoute } from "@/journal/entry-route";
import type { JournalEntryType } from "@/journal/entry-type";
import type { Queryable } from "@/server/db/db";
import {
  FRAME_OPERATION_CLOSED,
  FRAME_OPERATION_PLANNED,
  lockFrameOperationWithClose,
} from "@/server/frame-operations/frame-operations";
import {
  assertObject,
  assertUuid,
  trimmedText,
  ValidationError,
} from "@/server/validation";

export type JournalEntryState = "gueltig" | "annulliert";

/** Eine frühere Fassung eines Eintrags mit eigenem Urheber und Zeitstempel. */
export interface JournalRevision extends EntryRoute {
  text: string;
  author: string | null;
  createdAt: Date;
}

export interface JournalEntry extends EntryRoute {
  id: string;
  frameOperationId: string;
  /** Der Einsatz, in dessen ETB der Eintrag steht; ohne das ETB des Rahmeneinsatzes. */
  incidentId: string | null;
  number: number;
  createdAt: Date;
  text: string;
  type: JournalEntryType;
  state: JournalEntryState;
  author: string | null;
  /** Schreibzeitpunkt der aktuellen Fassung; null, wenn nie korrigiert. */
  editedAt: Date | null;
  /** Wann und von wem annulliert; null, wenn gültig oder vor dem 03.12.2026 annulliert. */
  annulledAt: Date | null;
  annulledBy: string | null;
  /** Frühere Fassungen, älteste zuerst. */
  revisions: JournalRevision[];
  /**
   * Wann der Eintrag offline auf dem Gerät erfasst wurde (Uhr des Geräts);
   * null, wenn er online geschrieben wurde oder die Gerätezeit nicht plausibel war.
   */
  recordedAt: Date | null;
  /**
   * Erst nach dem Abschluss angekommen (Nachtrag nach Abschluss): offline vor
   * dem Abschluss des Rahmeneinsatzes bzw. Einsatzes erfasst, bis 24 Stunden
   * danach nachgetragen.
   */
  afterClose: boolean;
}

interface JournalRow {
  id: string;
  frame_operation_id: string;
  incident_id: string | null;
  number: number;
  created_at: string | Date;
  text: string;
  type: JournalEntryType;
  state: JournalEntryState;
  author: string | null;
  edited_at: string | Date | null;
  annulled_at: string | Date | null;
  annulled_by: string | null;
  sender: string | null;
  recipient: string | null;
  channel: string | null;
  client_id: string | null;
  recorded_at: string | Date | null;
  after_close: boolean;
}

const toEntry = (
  row: JournalRow,
  revisions: JournalRevision[] = [],
): JournalEntry => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  incidentId: row.incident_id,
  number: row.number,
  createdAt: new Date(row.created_at),
  text: row.text,
  type: row.type,
  state: row.state,
  author: row.author,
  editedAt: row.edited_at ? new Date(row.edited_at) : null,
  annulledAt: row.annulled_at ? new Date(row.annulled_at) : null,
  annulledBy: row.annulled_by,
  sender: row.sender,
  recipient: row.recipient,
  channel: row.channel,
  revisions,
  recordedAt: row.recorded_at ? new Date(row.recorded_at) : null,
  afterClose: row.after_close,
});

interface RevisionRow {
  text: string;
  author: string | null;
  created_at: string | Date;
  sender: string | null;
  recipient: string | null;
  channel: string | null;
}

const toRevision = (row: RevisionRow): JournalRevision => ({
  text: row.text,
  author: row.author,
  createdAt: new Date(row.created_at),
  sender: row.sender,
  recipient: row.recipient,
  channel: row.channel,
});

const REVISION_COLUMNS = "text, author, created_at, sender, recipient, channel";

const COLUMNS =
  "id, frame_operation_id, incident_id, number, created_at, text, type, state, author, edited_at, annulled_at, annulled_by, sender, recipient, channel, client_id, recorded_at, after_close";

const MAX_TEXT_LENGTH = 10_000;
/** So weit darf die Uhr eines Geräts vorgehen, ohne dass die Gerätezeit verworfen wird. */
const DEVICE_CLOCK_AHEAD_MS = 5 * 60 * 1000;
/** So lange darf ein offline erfasster Eintrag auf dem Gerät gewartet haben. */
const OFFLINE_MAX_AGE_MS = 72 * 60 * 60 * 1000;

/**
 * Was das Gerät zu einem Eintrag mitschickt (Offline-Modus): seine eigene
 * Kennung und, wenn der Eintrag offline gewartet hat, wann er erfasst wurde.
 */
export interface DeviceEntry {
  id: string;
  recordedAt: Date | null;
}

/**
 * Prüft die Gerätedaten eines neuen Eintrags. Ein offline geschriebener
 * Eintrag geht nur unter dem Namen ein, unter dem er geschrieben wurde: Ist
 * jetzt jemand anderes angemeldet, wird er abgewiesen und bleibt auf dem Gerät.
 */
export function requireDeviceEntry(
  value: unknown,
  signedIn: string,
): DeviceEntry | undefined {
  if (value === undefined) return undefined;
  assertObject(value, "Ungültige Gerätedaten.");
  assertUuid(value.id);
  const { recordedAt, author } = value as Partial<DeviceEntryInput>;
  let time: Date | null = null;
  if (recordedAt !== null) {
    time = typeof recordedAt === "string" ? new Date(recordedAt) : null;
    if (!time || Number.isNaN(time.getTime()))
      throw new ValidationError("Ungültige Erfassungszeit.");
  }
  if (author !== signedIn) {
    const name = typeof author === "string" ? author.slice(0, 100) : "?";
    throw new ValidationError(
      `Der Eintrag wurde offline von ${name} geschrieben. Zum Nachtragen als ${name} anmelden.`,
    );
  }
  return { id: value.id, recordedAt: time };
}

/** So lange nach dem Abschluss nimmt ein ETB noch offline Erfasstes an. */
export const LATE_ENTRY_MS = 24 * 60 * 60 * 1000;

/**
 * Ob ein Eintrag nach dem Abschluss noch nachgetragen werden darf: Er wurde
 * offline vor dem Abschluss erfasst (plausible Gerätezeit) und kommt
 * höchstens 24 Stunden danach an.
 */
export function lateEntryAllowed(
  recordedAt: Date | null,
  closedAt: Date | null,
  now: Date,
): boolean {
  if (recordedAt === null || closedAt === null) return false;
  return (
    recordedAt.getTime() <= closedAt.getTime() &&
    now.getTime() <= closedAt.getTime() + LATE_ENTRY_MS
  );
}

/** Die Gerätezeit, wenn sie plausibel ist: nicht in der Zukunft, nicht zu alt. */
function plausibleRecordedAt(recordedAt: Date | null): Date | null {
  if (recordedAt === null || Number.isNaN(recordedAt.getTime())) return null;
  const now = Date.now();
  const time = recordedAt.getTime();
  if (time > now + DEVICE_CLOCK_AHEAD_MS || time < now - OFFLINE_MAX_AGE_MS)
    return null;
  return recordedAt;
}
const MAX_ROUTE_LENGTH = 200;

/**
 * Prüft, was eine Fassung eines Eintrags sagt, und liefert es getrimmt, wie
 * es gespeichert wird: der Text nicht leer, Von, An und Weg ohne Angabe
 * `null`. Die Längen gelten nach dem Trimmen.
 */
export function requireEntryContent(content: unknown): EntryContent {
  assertObject(content, "Ungültiger ETB-Eintrag.");
  const text = trimmedText(content.text, "Der Text", MAX_TEXT_LENGTH);
  if (!text) throw new ValidationError("Der Text darf nicht leer sein.");
  return {
    text,
    sender: trimmedRouteValue(content.sender, "Von"),
    recipient: trimmedRouteValue(content.recipient, "An"),
    channel: trimmedRouteValue(content.channel, "Der Weg"),
  };
}

function trimmedRouteValue(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return trimmedText(value, field, MAX_ROUTE_LENGTH) || null;
}

/**
 * Hängt einen Eintrag mit der nächsten lückenlosen Nummer an ein ETB an: das
 * des Rahmeneinsatzes oder, mit `incidentId`, das eines seiner Einsätze; die
 * Nummern laufen je ETB ab 1. Muss innerhalb einer Transaktion laufen; sperrt
 * die Rahmeneinsatz-Zeile, damit parallele Anhänge nicht dieselbe Nummer vergeben.
 *
 * Die Serialisierung leistet der `FOR UPDATE`-Lock ({@link lockFrameOperationWithClose});
 * ein Rahmeneinsatz in Vorbereitung nimmt keinen Eintrag an, ein
 * abgeschlossener nur den Nachtrag nach Abschluss ({@link lateEntryAllowed});
 * der `UNIQUE (frame_operation_id, number)`-Constraint ist der Backstop der DB. Beides
 * ist in `journal.test.ts` gepinnt. Die Uhrzeit wird erst unter dem Lock
 * genommen (`clock_timestamp()`, nicht der Transaktionsbeginn `now()`), damit
 * eine höhere Nummer nie eine frühere Uhrzeit trägt.
 */
export async function appendEntry(
  tx: Queryable,
  input: {
    frameOperationId: string;
    incidentId?: string | null;
    text: string;
    type: JournalEntryType;
    author: string | null;
    route: EntryRoute;
    /**
     * Vom Gerät geschrieben: Kommt dieselbe Kennung noch einmal (die Antwort
     * auf den ersten Versand ging verloren), liefert das den schon
     * gespeicherten Eintrag, statt ihn doppelt anzuhängen.
     */
    client?: DeviceEntry;
    /**
     * Der Einsatz dieses ETB ist abgeschlossen: wann, und was die Meldung
     * sagt, wenn der Eintrag dafür zu spät kommt.
     */
    incidentClosed?: { at: Date; message: string };
  },
): Promise<JournalEntry> {
  assertUuid(input.frameOperationId);
  const incidentId = input.incidentId ?? null;
  if (incidentId !== null) assertUuid(incidentId);
  if (input.client) assertUuid(input.client.id);
  const { text, sender, recipient, channel } = requireEntryContent({
    text: input.text,
    ...input.route,
  });
  const frameOperation = await lockFrameOperationWithClose(
    tx,
    input.frameOperationId,
  );
  if (input.client) {
    const { rows: known } = await tx.query<JournalRow>(
      `SELECT ${COLUMNS} FROM journal_entries WHERE client_id = $1`,
      [input.client.id],
    );
    if (known[0]) {
      const same =
        known[0].frame_operation_id === input.frameOperationId &&
        known[0].incident_id === incidentId &&
        known[0].author === input.author;
      if (!same)
        throw new ValidationError("Der Eintrag gehört zu einem anderen ETB.");
      return (await loadEntry(tx, known[0].id)) as JournalEntry;
    }
  }
  if (frameOperation.status === "planned")
    throw new ValidationError(FRAME_OPERATION_PLANNED);
  const recordedAt = plausibleRecordedAt(input.client?.recordedAt ?? null);
  // Abgeschlossen ist es nur noch für den Nachtrag nach Abschluss offen; der
  // Einsatz schließt vor seinem Rahmeneinsatz, seine Zeit gilt dann.
  const closed =
    input.incidentClosed ??
    (frameOperation.status === "closed"
      ? { at: frameOperation.closedAt, message: FRAME_OPERATION_CLOSED }
      : null);
  if (closed && !lateEntryAllowed(recordedAt, closed.at, new Date()))
    throw new ValidationError(closed.message);
  const { rows: numberRows } = await tx.query<{ next: number }>(
    `SELECT COALESCE(MAX(number), 0) + 1 AS next FROM journal_entries
      WHERE frame_operation_id = $1 AND incident_id IS NOT DISTINCT FROM $2`,
    [input.frameOperationId, incidentId],
  );
  const number = numberRows[0].next;

  const { rows } = await tx.query<JournalRow>(
    `INSERT INTO journal_entries
       (id, frame_operation_id, incident_id, number, text, type, author, sender,
        recipient, channel, client_id, recorded_at, after_close, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, clock_timestamp())
     RETURNING ${COLUMNS}`,
    [
      randomUUID(),
      input.frameOperationId,
      incidentId,
      number,
      text,
      input.type,
      input.author,
      sender,
      recipient,
      channel,
      input.client?.id ?? null,
      recordedAt,
      closed !== null,
    ],
  );
  return toEntry(rows[0]);
}

/** Das ETB des Rahmeneinsatzes, ohne die ETBs seiner Einsätze, nach Nummer. */
export async function listEntries(
  db: Queryable,
  frameOperationId: string,
): Promise<JournalEntry[]> {
  return listWhere(
    db,
    "frame_operation_id = $1 AND incident_id IS NULL",
    frameOperationId,
  );
}

/** Das ETB eines Einsatzes, nach Nummer. */
export async function listIncidentEntries(
  db: Queryable,
  incidentId: string,
): Promise<JournalEntry[]> {
  assertUuid(incidentId);
  return listWhere(db, "incident_id = $1", incidentId);
}

/** Die ETBs aller Einsätze eines Rahmeneinsatzes, je Einsatz nach Nummer. */
export async function listIncidentEntriesOf(
  db: Queryable,
  frameOperationId: string,
): Promise<JournalEntry[]> {
  return listWhere(
    db,
    "frame_operation_id = $1 AND incident_id IS NOT NULL",
    frameOperationId,
    "incident_id, number",
  );
}

async function listWhere(
  db: Queryable,
  where: string,
  param: string,
  order = "number",
): Promise<JournalEntry[]> {
  const { rows } = await db.query<JournalRow>(
    `SELECT ${COLUMNS} FROM journal_entries WHERE ${where} ORDER BY ${order}`,
    [param],
  );

  const { rows: revisionRows } = await db.query<
    RevisionRow & { entry_id: string }
  >(
    `SELECT entry_id, ${REVISION_COLUMNS}
       FROM journal_entry_revisions
      WHERE entry_id IN (SELECT id FROM journal_entries WHERE ${where})
      ORDER BY seq ASC`,
    [param],
  );

  const revisionsByEntry = new Map<string, JournalRevision[]>();
  for (const r of revisionRows) {
    const list = revisionsByEntry.get(r.entry_id) ?? [];
    list.push(toRevision(r));
    revisionsByEntry.set(r.entry_id, list);
  }

  return rows.map((row) => toEntry(row, revisionsByEntry.get(row.id) ?? []));
}

/** Lädt einen Eintrag samt früherer Fassungen; `forUpdate` sperrt seine Zeile. */
export async function loadEntry(
  tx: Queryable,
  entryId: string,
  forUpdate = false,
): Promise<JournalEntry | null> {
  const { rows } = await tx.query<JournalRow>(
    `SELECT ${COLUMNS} FROM journal_entries WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
    [entryId],
  );
  if (!rows[0]) return null;

  const { rows: revisionRows } = await tx.query<RevisionRow>(
    `SELECT ${REVISION_COLUMNS} FROM journal_entry_revisions WHERE entry_id = $1 ORDER BY seq ASC`,
    [entryId],
  );
  return toEntry(rows[0], revisionRows.map(toRevision));
}
