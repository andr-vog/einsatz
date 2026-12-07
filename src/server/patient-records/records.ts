import { randomUUID } from "node:crypto";
import {
  CLOSURE_LABELS,
  CLOSURES,
  type Closure,
  recordLabel,
} from "@/patient-records/closures";
import {
  isProtocolKind,
  PROTOCOL_KIND_LABELS,
  type ProtocolKind,
} from "@/patient-records/field-catalog";
import {
  extraFieldsFor,
  offeredKinds,
  withExtraFields,
} from "@/patient-records/frame-settings";
import {
  CONFIDENTIAL_FLAG,
  isConfidentialKey,
  isEmptyValue,
  type RecordValues,
  templateItems,
} from "@/patient-records/record-values";
import type {
  TemplateContent,
  TemplateCustomItem,
} from "@/patient-records/template";
import {
  type AuthenticatedUser,
  actorName,
  type Role,
} from "@/server/auth/users";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { closeIncident } from "@/server/incidents/incidents";
import { appendEntry } from "@/server/journal/journal";
import { assertUuid, ValidationError } from "@/server/validation";
import { readFramePatientSettings } from "./frame-settings";
import type { PatientKeyStore } from "./key-store";
import { openPatientData, sealPatientData } from "./patient-crypto";
import { deviceActor, deviceName, type PatientDevice } from "./patient-devices";
import { logRecordRead } from "./read-log";
import {
  readCurrentTemplateVersion,
  readTemplateVersion,
  type TemplateVersion,
} from "./templates";
import { normalizeRecordValue } from "./value-validation";

/**
 * Patientenprotokolle (Spezifikation 20, Etappe 3): anlegen, Werte erfassen,
 * übergeben, abschließen, Nachträge, lesen. Die Inhalte liegen im Schema
 * `patient` (Rolle aus `PATIENT_DATABASE_URL`, `pdb`), verschlüsselt mit dem
 * Schlüssel des Rahmeneinsatzes; Stellen, Einsätze, Vorlagen, ETB und das
 * technische Einsatzprotokoll liegen in `public` (`db`). ETB und technisches
 * Protokoll erfahren nur Nummer, Stelle bzw. Gerät und Funkrufname, nie
 * Inhalte (Entscheidung 8).
 *
 * Wer was darf (Entscheidungen 1, 4, 5, 14, 25):
 * - Schreiben nur das Gerät, das das Protokoll gerade führt: die UHS (jedes
 *   ihrer UHS-Geräte) oder das Helfergerät, solange es offen ist.
 * - Eine UHS liest jedes Protokoll, das sie einmal geführt hat, bis zum Ende
 *   des Rahmeneinsatzes, und schreibt Nachträge an abgeschlossene; ein
 *   UHS-Helfer über das Konto (Spezifikation 24) liest Abgeschlossenes oder
 *   Übergebenes nur noch 20 Minuten.
 * - Ein Helfergerät liest seine Protokolle bis 20 Minuten nach Übergabe oder
 *   Abschluss.
 * - Führung liest alle, auch nach dem Ende des Rahmeneinsatzes; Mitarbeit
 *   (ELW) alle bis zum Ende, ohne Name und Anschrift bei „Erhöhter
 *   Vertraulichkeit“; Admin erst nach dem Ende. Jeder Lesezugriff steht im
 *   Lesezugriffs-Protokoll.
 */

/** So lange nach Übergabe oder Abschluss liest ein Helfer sein Protokoll noch. */
export const HELPER_ACCESS_AFTER_MS = 20 * 60_000;

export type { Closure };

export const RECORD_NOT_FOUND = "Patientenprotokoll nicht gefunden.";

export const NOT_WRITABLE =
  "Dieses Protokoll kann dieses Gerät nicht (mehr) bearbeiten.";

export const KIND_NOT_OFFERED =
  "Diese Protokollart ist in diesem Rahmeneinsatz abgeschaltet.";

const NO_PATIENT_RECORDS_WHILE_PLANNED =
  "In der Vorbereitung gibt es noch keine Patientenprotokolle.";

const ADDENDUM_MAX = 4_000;
const CALL_SIGN_MAX = 80;
const MAX_CHANGES = 200;

/** Was ein Aufruf braucht: beide Verbindungen und die Schlüssel. */
export interface PatientContext {
  db: Db;
  pdb: Db;
  keys: PatientKeyStore;
  now?: Date;
}

/** Wer liest: ein angemeldetes Gerät oder ein Nutzer der vollen Anwendung. */
export type RecordViewer =
  | { kind: "device"; device: PatientDevice }
  | {
      kind: "user";
      user: AuthenticatedUser;
      frameOperationId: string;
      /** Das Gerät im Lesezugriffs-Protokoll, etwa „Browser 3f9a1c2e“. */
      browser: string;
    };

export type RecordStatus = "offen" | "abgeschlossen";

interface RecordRow {
  id: string;
  frame_operation_id: string;
  number: number;
  kind: ProtocolKind;
  template_version_id: string;
  extra_fields: TemplateCustomItem[];
  incident_id: string | null;
  late_entry: boolean;
  status: RecordStatus;
  closure: Closure | null;
  created_at: Date | string;
  created_by: string;
  closed_at: Date | string | null;
  closed_by: string | null;
}

interface HolderRow {
  record_id: string;
  station_id: string | null;
  device_id: string | null;
  holder: string;
  since: Date | string;
  until: Date | string | null;
}

const RECORD_COLUMNS = `r.id, r.frame_operation_id, r.number, r.kind,
  r.template_version_id, r.extra_fields, r.incident_id, r.late_entry, r.status, r.closure,
  r.created_at, r.created_by, r.closed_at, r.closed_by`;

/** Was ein Betrachter an einem Protokoll darf. */
export interface RecordAccess {
  read: boolean;
  write: boolean;
  addend: boolean;
  /** Ob Name und Anschrift auch unter „Erhöhter Vertraulichkeit“ sichtbar sind. */
  confidential: boolean;
}

const NO_ACCESS: RecordAccess = {
  read: false,
  write: false,
  addend: false,
  confidential: false,
};

const time = (value: Date | string | null): number =>
  value === null ? Number.POSITIVE_INFINITY : new Date(value).getTime();

/** Die Rechte eines Betrachters an einem Protokoll; siehe oben. */
/**
 * Ob ein Nutzer Inhalte von Protokollen liest: die Führung immer, die
 * Mitarbeit (ELW) während des Einsatzes, ein Admin erst nach dem Abschluss.
 * Ein Helfer liest hier nur, wenn er in die Führung des Rahmeneinsatzes
 * eingeteilt ist (Spez. 24), was der Aufrufer prüft (wie die Zuweisung der
 * Mitarbeit); die Einteilung endet mit dem Rahmeneinsatz.
 */
export function userReadsRecords(
  role: Role,
  frameOperationClosed: boolean,
): boolean {
  return (
    role === "fuehrung" ||
    (role === "admin" && frameOperationClosed) ||
    ((role === "mitarbeit" || role === "helfer") && !frameOperationClosed)
  );
}

export function recordAccess(
  viewer: RecordViewer,
  record: Pick<RecordRow, "frame_operation_id" | "status" | "closed_at">,
  holders: Pick<HolderRow, "station_id" | "device_id" | "until">[],
  frameOperationClosed: boolean,
  now: Date,
): RecordAccess {
  const open = record.status === "offen" && !frameOperationClosed;
  if (viewer.kind === "user") {
    if (viewer.frameOperationId !== record.frame_operation_id) return NO_ACCESS;
    return {
      read: userReadsRecords(viewer.user.role, frameOperationClosed),
      write: false,
      addend: false,
      confidential:
        viewer.user.role !== "mitarbeit" && viewer.user.role !== "helfer",
    };
  }
  const { device } = viewer;
  if (device.frameOperationId !== record.frame_operation_id || device.locked) {
    return NO_ACCESS;
  }
  const current = holders.find((h) => h.until === null);
  if (device.kind === "uhs") {
    // UHS-Helfer über das Konto (Spezifikation 24): wie ein Helfer auf dem
    // Fahrzeug, nur für die UHS: was sie führt, und das übrige noch 20
    // Minuten nach Übergabe oder Abschluss.
    const involved = device.uhsHelper
      ? holders.some(
          (h) =>
            h.station_id === device.stationId &&
            Math.min(time(h.until), time(record.closed_at)) +
              HELPER_ACCESS_AFTER_MS >
              now.getTime(),
        )
      : holders.some((h) => h.station_id === device.stationId);
    return {
      read: involved,
      write: open && current?.station_id === device.stationId,
      addend: involved && record.status === "abgeschlossen",
      confidential: true,
    };
  }
  const read = holders.some(
    (h) =>
      h.device_id === device.id &&
      Math.min(time(h.until), time(record.closed_at)) + HELPER_ACCESS_AFTER_MS >
        now.getTime(),
  );
  return {
    read,
    write: open && current?.device_id === device.id,
    addend: read && record.status === "abgeschlossen",
    confidential: true,
  };
}

async function frameOperationStatus(
  db: Queryable,
  frameOperationId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ status: string }>(
    "SELECT status FROM frame_operations WHERE id = $1",
    [frameOperationId],
  );
  return rows[0]?.status ?? null;
}

async function holdersOf(
  pdb: Queryable,
  recordIds: string[],
): Promise<HolderRow[]> {
  if (recordIds.length === 0) return [];
  const { rows } = await pdb.query<HolderRow>(
    `SELECT record_id, station_id, device_id, holder, since, until
       FROM patient.record_holders
      WHERE record_id = ANY($1::uuid[]) ORDER BY since, id`,
    [recordIds],
  );
  return rows;
}

/** Der Kontext (AAD), mit dem ein Wert verschlüsselt ist. */
export const valueContext = (recordId: string, key: string) =>
  `record-value:${recordId}:${key}`;
const addendumContext = (recordId: string) => `record-addendum:${recordId}`;

async function insertValues(
  pdb: Queryable,
  keys: PatientKeyStore,
  record: { id: string; frameOperationId: string },
  values: [string, unknown][],
  actor: { name: string; device: string },
): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const [key, value] of values) {
    const id = randomUUID();
    await pdb.query(
      `INSERT INTO patient.record_values
         (id, record_id, key, value, changed_by, device)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        record.id,
        key,
        await sealPatientData(
          keys,
          record.frameOperationId,
          JSON.stringify(value),
          valueContext(record.id, key),
        ),
        actor.name,
        actor.device,
      ],
    );
    ids[key] = id;
  }
  return ids;
}

/** Eine Änderung eines Werts im Verlauf. */
export interface ValueChange {
  id: string;
  key: string;
  value: unknown;
  changedAt: Date;
  changedBy: string;
  device: string;
}

async function readValues(
  pdb: Queryable,
  keys: PatientKeyStore,
  record: { id: string; frameOperationId: string },
): Promise<ValueChange[]> {
  const { rows } = await pdb.query<{
    id: string;
    key: string;
    value: string;
    changed_at: Date | string;
    changed_by: string;
    device: string;
  }>(
    `SELECT id, key, value, changed_at, changed_by, device
       FROM patient.record_values WHERE record_id = $1
      ORDER BY changed_at, id`,
    [record.id],
  );
  const changes: ValueChange[] = [];
  for (const row of rows) {
    changes.push({
      id: row.id,
      key: row.key,
      value: JSON.parse(
        await openPatientData(
          keys,
          record.frameOperationId,
          row.value,
          valueContext(record.id, row.key),
        ),
      ),
      changedAt: new Date(row.changed_at),
      changedBy: row.changed_by,
      device: row.device,
    });
  }
  return changes;
}

/** Je Schlüssel der jüngste Wert und die Id seiner Änderung. */
function currentOf(changes: ValueChange[]): {
  values: RecordValues;
  versions: Record<string, string>;
} {
  const values: RecordValues = {};
  const versions: Record<string, string> = {};
  for (const change of changes) {
    values[change.key] = change.value;
    versions[change.key] = change.id;
  }
  return { values, versions };
}

/**
 * Die Fassung, mit der ein Protokoll angelegt wurde, mit den Ergänzungen des
 * Rahmeneinsatzes, die es festhält.
 */
async function recordTemplate(
  db: Queryable,
  row: Pick<RecordRow, "template_version_id" | "extra_fields">,
): Promise<TemplateVersion> {
  const version = await readTemplateVersion(db, row.template_version_id);
  if (!version) {
    throw new Error(`Vorlagenfassung ${row.template_version_id} fehlt.`);
  }
  return {
    ...version,
    content: withExtraFields(version.content, row.extra_fields),
  };
}

interface IncidentInfo {
  id: string;
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
  reportedAt: Date;
}

/**
 * Ob ein Gerät ein Protokoll mit diesem Einsatz verknüpfen darf: ein
 * UHS-Gerät mit jedem offenen Einsatz, ein Helfergerät nur mit dem Einsatz,
 * dem sein Fahrzeug gerade zugewiesen ist (Andreas, 06.12.2026: ein Helfer
 * sieht nicht alle Einsätze).
 */
function deviceMayLink(device: PatientDevice, incidentId: string): boolean {
  return device.kind === "uhs" || device.vehicle?.incidentId === incidentId;
}

const NOT_THIS_INCIDENT =
  "Dieses Gerät verknüpft nur mit dem Einsatz seines Fahrzeugs.";

/** Ein Einsatz, wie ein Gerät ihn zur Auswahl sieht: ohne Meldende und ETB. */
export interface DeviceIncident {
  id: string;
  number: number;
  title: string;
  keyword: string | null;
  address: string | null;
}

/**
 * Die offenen Einsätze, mit denen ein Gerät Protokolle verknüpfen darf (siehe
 * {@link deviceMayLink}), nach Nummer.
 */
export async function deviceIncidents(
  db: Queryable,
  device: PatientDevice,
): Promise<DeviceIncident[]> {
  if (device.kind === "helfer" && !device.vehicle?.incidentId) return [];
  const { rows } = await db.query<DeviceIncident>(
    `SELECT id, number, title, keyword, address FROM incidents
      WHERE frame_operation_id = $1 AND closed_at IS NULL
        AND ($2::uuid IS NULL OR id = $2)
      ORDER BY number`,
    [
      device.frameOperationId,
      device.kind === "helfer" ? device.vehicle?.incidentId : null,
    ],
  );
  return rows;
}

/**
 * Der Einsatz, mit dem ein neues Protokoll verknüpft wird: ein offener oder,
 * für eine UHS, einer, den die Einsatzleitung an diese UHS übergab und den sie
 * noch nicht als erledigt markiert hat (er ist dann schon abgeschlossen).
 */
async function openIncidentOf(
  db: Queryable,
  frameOperationId: string,
  incidentId: string,
  stationId: string | null = null,
): Promise<IncidentInfo> {
  assertUuid(incidentId);
  const { rows } = await db.query<{
    id: string;
    number: number;
    title: string;
    keyword: string | null;
    address: string | null;
    reported_at: Date | string;
  }>(
    `SELECT id, number, title, keyword, address, reported_at FROM incidents
      WHERE id = $1 AND frame_operation_id = $2
        AND (closed_at IS NULL
             OR (handed_to_station_id = $3 AND uhs_done_at IS NULL))`,
    [incidentId, frameOperationId, stationId],
  );
  const row = rows[0];
  if (!row) throw new ValidationError("Einsatz nicht gefunden.");
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    keyword: row.keyword,
    address: row.address,
    reportedAt: new Date(row.reported_at),
  };
}

/**
 * Was aus dem verknüpften Einsatz ins Protokoll kommt, wo die Vorlage das
 * Feld hat (Entscheidung 28).
 */
function incidentPrefill(incident: IncidentInfo): [string, string][] {
  return [
    ["einsatz.einsatz", `E ${incident.number} ${incident.title}`],
    ["einsatz.stichwort", incident.keyword ?? ""],
    ["einsatz.adresse", incident.address ?? ""],
    ["zeiten.alarmierung", incident.reportedAt.toISOString()],
  ];
}

function onlyTemplateKeys(
  content: TemplateContent,
  values: [string, unknown][],
): [string, unknown][] {
  const items = templateItems(content);
  return values.filter(
    ([key, value]) => items.has(key) && !isEmptyValue(value),
  );
}

/** Wer schreibt, als Momentaufnahme, und auf welchem Gerät. */
const writer = (device: PatientDevice) => ({
  name: deviceActor(device),
  device: deviceName(device),
});

/**
 * Der Name der Stelle bzw. des Helfers, der ein Protokoll führt, mit
 * Fahrzeug „Helfer 3 (RTW 1/83-1)“.
 */
const holderName = (device: PatientDevice) =>
  device.kind === "uhs"
    ? (device.stationName as string)
    : device.viaAccount
      ? `${device.holderName} (${device.vehicle?.callSign})`
      : device.vehicle
        ? `Helfer ${device.number} (${device.vehicle.callSign})`
        : `Helfer ${device.number}`;

/**
 * Legt ein Protokoll an, geführt von der UHS des Geräts bzw. vom Helfergerät,
 * mit der neuesten Fassung der Vorlage seiner Art und den Ergänzungen des
 * Rahmeneinsatzes; eine dort abgeschaltete Art weist es ab. Vorbelegt werden die
 * Organisation und, mit verknüpftem Einsatz, dessen Angaben. Ein
 * Helfergerät verknüpft nur mit dem Einsatz seines Fahrzeugs. Ins ETB kommt
 * „P 12 in UHS 1 aufgenommen“.
 */
export async function createRecord(
  ctx: PatientContext,
  device: PatientDevice,
  input: { kind: unknown; incidentId?: unknown; lateEntry?: unknown },
): Promise<{ id: string; number: number }> {
  if (!isProtocolKind(input.kind)) {
    throw new ValidationError("Unbekannte Protokollart.");
  }
  const kind = input.kind;
  const lateEntry = input.lateEntry === true;
  const frameOperationId = device.frameOperationId;
  const status = await frameOperationStatus(ctx.db, frameOperationId);
  if (status === "planned") {
    throw new ValidationError(NO_PATIENT_RECORDS_WHILE_PLANNED);
  }
  const incidentId =
    input.incidentId === null || input.incidentId === undefined
      ? null
      : String(input.incidentId);
  if (incidentId !== null && !deviceMayLink(device, incidentId)) {
    throw new ValidationError(NOT_THIS_INCIDENT);
  }
  const incident =
    incidentId === null
      ? null
      : await openIncidentOf(
          ctx.db,
          frameOperationId,
          incidentId,
          device.kind === "uhs" ? device.stationId : null,
        );
  const settings = await readFramePatientSettings(ctx.db, frameOperationId);
  if (!offeredKinds(settings).includes(kind)) {
    throw new ValidationError(KIND_NOT_OFFERED);
  }
  const extraFields = extraFieldsFor(settings, kind);
  const version = await readCurrentTemplateVersion(ctx.db, kind);
  const content = withExtraFields(version.content, extraFields);
  const prefill = onlyTemplateKeys(content, [
    ["einsatz.organisation", version.snapshot.organization],
    ...(incident ? incidentPrefill(incident) : []),
  ]);

  const id = randomUUID();
  const actor = writer(device);
  const number = await ctx.pdb.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `patient-record-number:${frameOperationId}`,
    ]);
    const {
      rows: [next],
    } = await tx.query<{ number: number }>(
      `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM patient.records
        WHERE frame_operation_id = $1`,
      [frameOperationId],
    );
    await tx.query(
      `INSERT INTO patient.records
         (id, frame_operation_id, number, created_by, kind,
          template_version_id, extra_fields, incident_id, late_entry)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        id,
        frameOperationId,
        next.number,
        actor.name,
        kind,
        version.id,
        JSON.stringify(extraFields),
        incident?.id ?? null,
        lateEntry,
      ],
    );
    await tx.query(
      `INSERT INTO patient.record_holders
         (id, record_id, station_id, device_id, holder)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        randomUUID(),
        id,
        device.kind === "uhs" ? device.stationId : null,
        device.kind === "helfer" ? device.id : null,
        holderName(device),
      ],
    );
    await insertValues(tx, ctx.keys, { id, frameOperationId }, prefill, actor);
    return next.number;
  });

  const label = recordLabel(number);
  const text =
    (device.kind === "uhs"
      ? `${label} in ${device.stationName} aufgenommen`
      : `${label} von ${holderName(device)} aufgenommen`) +
    (lateEntry ? " (nacherfasst)" : "");
  await ctx.db.transaction(async (tx) => {
    await appendEntry(tx, {
      frameOperationId,
      text,
      type: "patient-aufgenommen",
      author: actor.name,
      route: { sender: null, recipient: null, channel: null },
    });
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "patientenprotokoll-angelegt",
      actor: actor.name,
      text: `${label} angelegt (${PROTOCOL_KIND_LABELS[kind]})`,
    });
  });
  return { id, number };
}

/** Ein Protokoll in einer Liste, ohne Inhalte. */
export interface RecordSummary {
  id: string;
  number: number;
  kind: ProtocolKind;
  status: RecordStatus;
  closure: Closure | null;
  /** Wer es gerade führt bzw. zuletzt führte, z. B. „UHS 1“ oder „Helfer 3“. */
  holder: string;
  lateEntry: boolean;
  createdAt: Date;
  closedAt: Date | null;
}

/**
 * Die Protokolle, die ein Betrachter sieht, neueste zuerst, ohne Inhalte;
 * kein Lesezugriff im Sinne des Lesezugriffs-Protokolls. Ein Nutzer sieht
 * die Liste des ganzen Rahmeneinsatzes, auch wenn er Inhalte (noch) nicht
 * lesen darf.
 */
export async function listRecords(
  ctx: PatientContext,
  viewer: RecordViewer,
): Promise<RecordSummary[]> {
  const now = ctx.now ?? new Date();
  const frameOperationId =
    viewer.kind === "device"
      ? viewer.device.frameOperationId
      : viewer.frameOperationId;
  assertUuid(frameOperationId);
  if (viewer.kind === "device" && viewer.device.locked) return [];
  const { rows } = await ctx.pdb.query<RecordRow>(
    viewer.kind === "user"
      ? `SELECT ${RECORD_COLUMNS} FROM patient.records r
          WHERE r.frame_operation_id = $1 ORDER BY r.number DESC`
      : `SELECT ${RECORD_COLUMNS} FROM patient.records r
          WHERE r.frame_operation_id = $1 AND EXISTS (
            SELECT 1 FROM patient.record_holders h WHERE h.record_id = r.id
               AND (h.station_id = $2 OR h.device_id = $3))
          ORDER BY r.number DESC`,
    viewer.kind === "user"
      ? [frameOperationId]
      : [
          frameOperationId,
          viewer.device.kind === "uhs" ? viewer.device.stationId : null,
          viewer.device.kind === "helfer" ? viewer.device.id : null,
        ],
  );
  const holders = await holdersOf(
    ctx.pdb,
    rows.map((r) => r.id),
  );
  return rows
    .filter(
      (row) =>
        viewer.kind === "user" ||
        recordAccess(
          viewer,
          row,
          holders.filter((h) => h.record_id === row.id),
          false,
          now,
        ).read,
    )
    .map((row) => {
      const own = holders.filter((h) => h.record_id === row.id);
      return {
        id: row.id,
        number: row.number,
        kind: row.kind,
        status: row.status,
        closure: row.closure,
        holder: own.at(-1)?.holder ?? "",
        lateEntry: row.late_entry,
        createdAt: new Date(row.created_at),
        closedAt: row.closed_at === null ? null : new Date(row.closed_at),
      };
    });
}

/** Wie viele Protokolle des Rahmeneinsatzes offen sind (Entscheidung 9). */
export async function countOpenRecords(
  pdb: Queryable,
  frameOperationId: string,
): Promise<number> {
  assertUuid(frameOperationId);
  const { rows } = await pdb.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM patient.records
      WHERE frame_operation_id = $1 AND status = 'offen'`,
    [frameOperationId],
  );
  return rows[0].count;
}

/**
 * Wie viele Protokolle der Rahmeneinsatz hat, offen und insgesamt: nur Zahlen,
 * für die Mobilansicht (Spezifikation 05). Zählen ist kein Lesezugriff.
 */
export async function countRecords(
  pdb: Queryable,
  frameOperationId: string,
): Promise<{ open: number; total: number }> {
  assertUuid(frameOperationId);
  const { rows } = await pdb.query<{ open: number; total: number }>(
    `SELECT count(*) FILTER (WHERE status = 'offen')::int AS open,
            count(*)::int AS total
       FROM patient.records WHERE frame_operation_id = $1`,
    [frameOperationId],
  );
  return rows[0];
}

/** Ein offenes Protokoll in der Lage: nur Nummer, Einsatz und wer es führt. */
export interface LagePatient {
  number: number;
  incidentId: string | null;
  /** Wer es gerade führt, z. B. „UHS 1“ oder „Helfer 3 (RTW 1/83-1)“. */
  holder: string;
  createdAt: Date;
}

/**
 * Die offenen Protokolle des Rahmeneinsatzes für die Lage (Andreas,
 * 06.12.2026: auch Patienten ohne Einsatz erscheinen in der Lage), nach
 * Nummer: ohne Inhalte, wie im ETB („P 12 von Helfer 3 aufgenommen“), also
 * kein Lesezugriff.
 */
export async function listLagePatients(
  pdb: Queryable,
  frameOperationId: string,
): Promise<LagePatient[]> {
  assertUuid(frameOperationId);
  const { rows } = await pdb.query<{
    number: number;
    incident_id: string | null;
    holder: string;
    created_at: Date | string;
  }>(
    `SELECT r.number, r.incident_id, h.holder, r.created_at
       FROM patient.records r
       JOIN patient.record_holders h ON h.record_id = r.id AND h.until IS NULL
      WHERE r.frame_operation_id = $1 AND r.status = 'offen'
      ORDER BY r.number`,
    [frameOperationId],
  );
  return rows.map((r) => ({
    number: r.number,
    incidentId: r.incident_id,
    holder: r.holder,
    createdAt: new Date(r.created_at),
  }));
}

/** Ein Abschnitt der Versorgungskette. */
export interface RecordHolder {
  holder: string;
  stationId: string | null;
  since: Date;
  until: Date | null;
}

/** Ein Aufenthalt in einem UHS-Bereich (Spezifikation 22). */
export interface RecordPlacementView {
  /** „UHS 1 · Sichtung“. */
  section: string;
  since: Date;
  /** Bis zur Verlegung, Übergabe oder zum Abschluss; offen null. */
  until: Date | null;
  placedBy: string;
}

export interface RecordAddendum {
  text: string;
  createdAt: Date;
  createdBy: string;
}

/** Ein Protokoll mit Inhalten, wie ein Betrachter es lesen darf. */
export interface RecordDetail extends RecordSummary {
  frameOperationId: string;
  createdBy: string;
  closedBy: string | null;
  template: TemplateVersion;
  incident: { id: string; number: number; title: string } | null;
  /** Je Schlüssel der aktuelle Wert. */
  values: RecordValues;
  /** Je Schlüssel die Id seiner jüngsten Änderung, für die Konfliktprüfung. */
  versions: Record<string, string>;
  /** Alle Änderungen, älteste zuerst. */
  history: ValueChange[];
  holders: RecordHolder[];
  /** Die Bereiche, in denen es in einer UHS lag, älteste zuerst. */
  placements: RecordPlacementView[];
  addenda: RecordAddendum[];
  access: RecordAccess;
  /** Ob Name und Anschrift wegen „Erhöhter Vertraulichkeit“ verborgen sind. */
  confidentialHidden: boolean;
}

/** Wer im Lesezugriffs-Protokoll steht. */
function readerOf(viewer: RecordViewer) {
  if (viewer.kind === "user") {
    return {
      name: actorName(viewer.user),
      userId: viewer.user.id,
      device: viewer.browser,
    };
  }
  return {
    name: deviceActor(viewer.device),
    userId: null,
    device: deviceName(viewer.device),
  };
}

/**
 * Liest ein Protokoll mit Inhalten, wenn der Betrachter darf, und hält den
 * Lesezugriff fest; sonst null. Mitarbeit sieht unter „Erhöhter
 * Vertraulichkeit“ Name und Anschrift nicht, auch nicht im Verlauf.
 */
export async function readRecord(
  ctx: PatientContext,
  viewer: RecordViewer,
  number: number,
): Promise<RecordDetail | null> {
  const now = ctx.now ?? new Date();
  const frameOperationId =
    viewer.kind === "device"
      ? viewer.device.frameOperationId
      : viewer.frameOperationId;
  assertUuid(frameOperationId);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  const { rows } = await ctx.pdb.query<RecordRow>(
    `SELECT ${RECORD_COLUMNS} FROM patient.records r
      WHERE r.frame_operation_id = $1 AND r.number = $2`,
    [frameOperationId, number],
  );
  const row = rows[0];
  if (!row) return null;
  const holders = await holdersOf(ctx.pdb, [row.id]);
  const frameClosed =
    (await frameOperationStatus(ctx.db, frameOperationId)) === "closed";
  const access = recordAccess(viewer, row, holders, frameClosed, now);
  if (!access.read) return null;

  await logRecordRead(ctx.pdb, row.id, readerOf(viewer), now);
  return detailOf(ctx, row, holders, access);
}

/**
 * Ein Protokoll mit allen Inhalten, ohne Prüfung und ohne Eintrag im
 * Lesezugriffs-Protokoll: nur für das PDF/A der Ablage, das der Server bei
 * Ende des Rahmeneinsatzes selbst setzt (Entscheidung 19). Wer es dann
 * herunterlädt, steht im Lesezugriffs-Protokoll.
 */
export async function readRecordForArchive(
  ctx: PatientContext,
  recordId: string,
): Promise<RecordDetail> {
  assertUuid(recordId);
  const { rows } = await ctx.pdb.query<RecordRow>(
    `SELECT ${RECORD_COLUMNS} FROM patient.records r WHERE r.id = $1`,
    [recordId],
  );
  const row = rows[0];
  if (!row) throw new ValidationError(RECORD_NOT_FOUND);
  return detailOf(ctx, row, await holdersOf(ctx.pdb, [row.id]), {
    read: true,
    write: false,
    addend: false,
    confidential: true,
  });
}

async function detailOf(
  ctx: PatientContext,
  row: RecordRow,
  holders: HolderRow[],
  access: RecordAccess,
): Promise<RecordDetail> {
  const frameOperationId = row.frame_operation_id;
  const record = { id: row.id, frameOperationId };
  let history = await readValues(ctx.pdb, ctx.keys, record);
  const hide =
    !access.confidential &&
    currentOf(history).values[CONFIDENTIAL_FLAG] === true;
  if (hide) history = history.filter((c) => !isConfidentialKey(c.key));
  const { values, versions } = currentOf(history);

  const { rows: addendumRows } = await ctx.pdb.query<{
    text: string;
    created_at: Date | string;
    created_by: string;
  }>(
    `SELECT text, created_at, created_by FROM patient.record_addenda
      WHERE record_id = $1 ORDER BY created_at, id`,
    [row.id],
  );
  const addenda: RecordAddendum[] = [];
  for (const a of addendumRows) {
    addenda.push({
      text: await openPatientData(
        ctx.keys,
        frameOperationId,
        a.text,
        addendumContext(row.id),
      ),
      createdAt: new Date(a.created_at),
      createdBy: a.created_by,
    });
  }

  let incident: RecordDetail["incident"] = null;
  if (row.incident_id) {
    const { rows: incidents } = await ctx.db.query<{
      number: number;
      title: string;
    }>("SELECT number, title FROM incidents WHERE id = $1", [row.incident_id]);
    if (incidents[0]) incident = { id: row.incident_id, ...incidents[0] };
  }

  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    status: row.status,
    closure: row.closure,
    holder: holders.at(-1)?.holder ?? "",
    lateEntry: row.late_entry,
    createdAt: new Date(row.created_at),
    closedAt: row.closed_at === null ? null : new Date(row.closed_at),
    frameOperationId,
    createdBy: row.created_by,
    closedBy: row.closed_by,
    template: await recordTemplate(ctx.db, row),
    incident,
    values,
    versions,
    history,
    holders: holders.map((h) => ({
      holder: h.holder,
      stationId: h.station_id,
      since: new Date(h.since),
      until: h.until === null ? null : new Date(h.until),
    })),
    placements: await placementsOf(ctx, row),
    addenda,
    access,
    confidentialHidden: hide,
  };
}

/**
 * Die Bereiche eines Protokolls mit Namen. Eine Belegung endet mit der
 * Verlegung, der Übergabe an eine andere Stelle oder dem Abschluss, je
 * nachdem, was zuerst kam.
 */
async function placementsOf(
  ctx: PatientContext,
  row: RecordRow,
): Promise<RecordPlacementView[]> {
  const { rows } = await ctx.pdb.query<{
    section_id: string;
    since: Date | string;
    ended: Date | string | null;
    placed_by: string;
  }>(
    `SELECT p.section_id, p.since, p.placed_by,
            nullif(least(coalesce(p.until, 'infinity'),
                         coalesce(h.until, 'infinity'),
                         coalesce(r.closed_at, 'infinity')),
                   'infinity') AS ended
       FROM patient.record_placements p
       JOIN patient.records r ON r.id = p.record_id
       LEFT JOIN patient.record_holders h
         ON h.record_id = p.record_id AND h.station_id = p.station_id
        AND h.since <= p.since AND (h.until IS NULL OR h.until > p.since)
      WHERE p.record_id = $1
      ORDER BY p.since, p.id`,
    [row.id],
  );
  if (rows.length === 0) return [];
  const { rows: names } = await ctx.db.query<{ id: string; name: string }>(
    `SELECT u.id, st.name || ' · ' || u.name AS name
       FROM uhs_sections u JOIN stations st ON st.id = u.station_id
      WHERE u.id = ANY($1::uuid[])`,
    [rows.map((r) => r.section_id)],
  );
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  return rows.map((r) => ({
    section: nameOf.get(r.section_id) ?? "Bereich",
    since: new Date(r.since),
    until: r.ended === null ? null : new Date(r.ended),
    placedBy: r.placed_by,
  }));
}

/**
 * Sperrt ein Protokoll des Geräts zum Schreiben und prüft, was das Gerät
 * darf. Nur in einer Transaktion auf `pdb`.
 */
export async function lockForDevice(
  tx: Queryable,
  device: PatientDevice,
  recordId: string,
  now: Date,
): Promise<{ row: RecordRow; access: RecordAccess; holders: HolderRow[] }> {
  assertUuid(recordId);
  const { rows } = await tx.query<RecordRow>(
    `SELECT ${RECORD_COLUMNS} FROM patient.records r
      WHERE r.id = $1 AND r.frame_operation_id = $2 FOR UPDATE`,
    [recordId, device.frameOperationId],
  );
  const row = rows[0];
  if (!row) throw new ValidationError(RECORD_NOT_FOUND);
  const holders = await holdersOf(tx, [row.id]);
  const access = recordAccess(
    { kind: "device", device },
    row,
    holders,
    false,
    now,
  );
  if (!access.read) throw new ValidationError(RECORD_NOT_FOUND);
  return { row, access, holders };
}

/** Eine Änderung, die ein Gerät speichert. */
export interface ValueInput {
  key: string;
  value: unknown;
  /** Die Id der Änderung, die das Gerät zuletzt sah; null, wenn noch keine. */
  base: string | null;
}

/**
 * Speichert geänderte Werte eines offenen Protokolls, das das Gerät führt.
 * Jede Änderung ist eine neue Zeile mit Urheber; hat ein anderes Gerät ein
 * Feld inzwischen geändert, wird nichts gespeichert. Liefert die Ids der
 * neuen Änderungen je Schlüssel.
 */
export async function saveRecordValues(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  changes: unknown,
): Promise<Record<string, string>> {
  const now = ctx.now ?? new Date();
  if (
    !Array.isArray(changes) ||
    changes.length === 0 ||
    changes.length > MAX_CHANGES
  ) {
    throw new ValidationError("Ungültige Änderungen.");
  }
  return ctx.pdb.transaction(async (tx) => {
    const { row, access } = await lockForDevice(tx, device, recordId, now);
    if (!access.write) throw new ValidationError(NOT_WRITABLE);
    const template = await recordTemplate(ctx.db, row);
    const items = templateItems(template.content);
    const seen = new Set<string>();
    const normalized: [string, unknown][] = [];
    for (const change of changes as unknown[]) {
      const { key, value, base } = (change ?? {}) as Partial<ValueInput>;
      const item = typeof key === "string" ? items.get(key) : undefined;
      if (!item || seen.has(item.kind === "custom" ? item.id : item.key)) {
        throw new ValidationError("Unbekanntes oder doppeltes Feld.");
      }
      if (base !== null && typeof base !== "string") {
        throw new ValidationError("Ungültige Änderungen.");
      }
      seen.add(key as string);
      normalized.push([
        key as string,
        normalizeRecordValue(item, template.snapshot, value),
      ]);
    }
    const { rows: latest } = await tx.query<{ key: string; id: string }>(
      `SELECT DISTINCT ON (key) key, id FROM patient.record_values
        WHERE record_id = $1 AND key = ANY($2::text[])
        ORDER BY key, changed_at DESC, id DESC`,
      [row.id, [...seen]],
    );
    const conflicts = (changes as ValueInput[]).filter(
      (c) => (latest.find((l) => l.key === c.key)?.id ?? null) !== c.base,
    );
    if (conflicts.length > 0) {
      throw new ValidationError(
        `Inzwischen auf einem anderen Gerät geändert: ${conflicts
          .map((c) => items.get(c.key)?.label)
          .join(", ")}. Bitte die Seite neu laden.`,
      );
    }
    return insertValues(
      tx,
      ctx.keys,
      { id: row.id, frameOperationId: row.frame_operation_id },
      normalized,
      writer(device),
    );
  });
}

/**
 * Verknüpft ein offenes Protokoll mit einem offenen Einsatz des
 * Rahmeneinsatzes oder löst die Verknüpfung (null). Leere Felder, die der
 * Einsatz kennt, werden vorbelegt.
 */
export async function linkRecordIncident(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  incidentId: unknown,
): Promise<void> {
  const now = ctx.now ?? new Date();
  if (incidentId !== null && !deviceMayLink(device, String(incidentId))) {
    throw new ValidationError(NOT_THIS_INCIDENT);
  }
  const incident =
    incidentId === null
      ? null
      : await openIncidentOf(
          ctx.db,
          device.frameOperationId,
          String(incidentId),
        );
  await ctx.pdb.transaction(async (tx) => {
    const { row, access } = await lockForDevice(tx, device, recordId, now);
    if (!access.write) throw new ValidationError(NOT_WRITABLE);
    await tx.query(
      "UPDATE patient.records SET incident_id = $2 WHERE id = $1",
      [row.id, incident?.id ?? null],
    );
    if (!incident) return;
    const template = await recordTemplate(ctx.db, row);
    const record = { id: row.id, frameOperationId: row.frame_operation_id };
    const { values } = currentOf(await readValues(tx, ctx.keys, record));
    const prefill = onlyTemplateKeys(
      template.content,
      incidentPrefill(incident),
    ).filter(([key]) => isEmptyValue(values[key]));
    await insertValues(tx, ctx.keys, record, prefill, writer(device));
  });
}

/** Die Pflichtfelder einer Fassung, die in `values` leer sind. */
export function missingRequired(
  content: TemplateContent,
  values: RecordValues,
): string[] {
  return content.sections
    .flatMap((s) => s.items)
    .filter(
      (item) =>
        item.kind !== "block" &&
        item.required &&
        isEmptyValue(values[item.kind === "custom" ? item.id : item.key]),
    )
    .map((item) => item.label);
}

function requireCallSign(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ValidationError("Der Funkrufname fehlt.");
  }
  const callSign = value.trim();
  if (callSign.length > CALL_SIGN_MAX) {
    throw new ValidationError(
      `Der Funkrufname ist länger als ${CALL_SIGN_MAX} Zeichen.`,
    );
  }
  return callSign;
}

/**
 * Schließt ein offenes Protokoll ab; danach ist es unveränderbar
 * (Entscheidung 13). Die Übergabe an den Rettungsdienst braucht den
 * Funkrufnamen und steht im ETB („P 12 an RTW 1/83-1 übergeben“); Ziel und
 * Zeit kommen ins Protokoll, wo die Vorlage die Felder hat. Außer „ohne
 * Patientenkontakt“ verlangt jeder Abschluss die Pflichtfelder.
 */
export async function closeRecord(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  input: { closure: unknown; callSign?: unknown; destination?: unknown },
): Promise<FinishedRecord> {
  const now = ctx.now ?? new Date();
  if (!(CLOSURES as readonly unknown[]).includes(input.closure)) {
    throw new ValidationError("Unbekannte Abschlussart.");
  }
  const closure = input.closure as Closure;
  const callSign =
    closure === "rettungsdienst" ? requireCallSign(input.callSign) : null;
  const destination =
    closure === "rettungsdienst" && typeof input.destination === "string"
      ? input.destination.trim().slice(0, 200)
      : "";
  const actor = writer(device);
  const finished = await ctx.pdb.transaction(async (tx) => {
    const { row, access } = await lockForDevice(tx, device, recordId, now);
    if (!access.write) throw new ValidationError(NOT_WRITABLE);
    const template = await recordTemplate(ctx.db, row);
    const record = { id: row.id, frameOperationId: row.frame_operation_id };
    const { values } = currentOf(await readValues(tx, ctx.keys, record));
    const extra: [string, unknown][] =
      callSign === null
        ? []
        : onlyTemplateKeys(template.content, [
            ["uebergabe.funkrufname", callSign],
            ["uebergabe.transportziel", destination],
            [
              "zeiten.uebergabe",
              isEmptyValue(values["zeiten.uebergabe"]) ? now.toISOString() : "",
            ],
          ]);
    if (closure !== "ohne-patientenkontakt") {
      const missing = missingRequired(template.content, {
        ...values,
        ...Object.fromEntries(extra),
      });
      if (missing.length > 0) {
        throw new ValidationError(
          `Bitte erst die Pflichtfelder ausfüllen: ${missing.join(", ")}.`,
        );
      }
    }
    await insertValues(tx, ctx.keys, record, extra, actor);
    await tx.query(
      `UPDATE patient.records
          SET status = 'abgeschlossen', closure = $2, closed_at = $3,
              closed_by = $4
        WHERE id = $1`,
      [row.id, closure, now, actor.name],
    );
    return { number: row.number, incidentId: row.incident_id };
  });
  const label = recordLabel(finished.number);
  await ctx.db.transaction(async (tx) => {
    if (callSign !== null) {
      await appendEntry(tx, {
        frameOperationId: device.frameOperationId,
        text: `${label} an ${callSign} übergeben`,
        type: "patient-übergeben",
        author: actor.name,
        route: { sender: null, recipient: null, channel: null },
      });
    }
    await appendLogEntry(tx, {
      frameOperationId: device.frameOperationId,
      kind: "patientenprotokoll-abgeschlossen",
      actor: actor.name,
      text: `${label} abgeschlossen: ${CLOSURE_LABELS[closure]}`,
    });
  });
  return finished;
}

/**
 * Übergibt ein offenes Protokoll innerhalb der Versorgungskette an eine
 * (andere) UHS des Rahmeneinsatzes, etwa von der Streife an die UHS. Die
 * übernehmende UHS führt es weiter; ins ETB kommt „P 12 an UHS 2 übergeben“.
 */
export async function handOverRecord(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  stationId: string,
): Promise<FinishedRecord> {
  const now = ctx.now ?? new Date();
  assertUuid(stationId);
  const { rows: stations } = await ctx.db.query<{ name: string }>(
    `SELECT name FROM stations
      WHERE id = $1 AND frame_operation_id = $2 AND kind = 'uhs'`,
    [stationId, device.frameOperationId],
  );
  const station = stations[0];
  if (!station) throw new ValidationError("Stelle nicht gefunden.");
  const actor = writer(device);
  const finished = await ctx.pdb.transaction(async (tx) => {
    const { row, access, holders } = await lockForDevice(
      tx,
      device,
      recordId,
      now,
    );
    if (!access.write) throw new ValidationError(NOT_WRITABLE);
    if (holders.find((h) => h.until === null)?.station_id === stationId) {
      throw new ValidationError(`Das Protokoll ist schon bei ${station.name}.`);
    }
    await tx.query(
      `UPDATE patient.record_holders SET until = clock_timestamp()
        WHERE record_id = $1 AND until IS NULL`,
      [row.id],
    );
    await tx.query(
      `INSERT INTO patient.record_holders (id, record_id, station_id, holder)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), row.id, stationId, station.name],
    );
    return { number: row.number, incidentId: row.incident_id };
  });
  const label = recordLabel(finished.number);
  await ctx.db.transaction(async (tx) => {
    await appendEntry(tx, {
      frameOperationId: device.frameOperationId,
      text: `${label} an ${station.name} übergeben`,
      type: "patient-übergeben",
      author: actor.name,
      route: { sender: null, recipient: null, channel: null },
    });
    await appendLogEntry(tx, {
      frameOperationId: device.frameOperationId,
      kind: "patientenprotokoll-übergeben",
      actor: actor.name,
      text: `${label} an ${station.name} übergeben`,
    });
  });
  return finished;
}

/** Was nach Abschluss oder Übergabe vom Protokoll bleibt: Nummer und Einsatz. */
export interface FinishedRecord {
  number: number;
  incidentId: string | null;
}

/**
 * Wie die Versorgung an einem Gerät endet: ein Abschluss (siehe
 * {@link closeRecord}) oder die Übergabe an eine UHS (siehe
 * {@link handOverRecord}); bei der Übergabe bleibt das Protokoll offen und die
 * UHS führt es weiter. Das UHS-Modul hängt die Aufnahme an diese Übergabe.
 */
export type RecordEnd =
  | { closure: unknown; callSign?: unknown; destination?: unknown }
  | { handOverTo: string };

/**
 * „Abschließen“ am Gerät (Andreas, 06.12.2026): schließt ab oder übergibt an
 * eine UHS und meldet den verknüpften Einsatz, wenn das Gerät ihn jetzt
 * abschließen darf (siehe {@link closableIncident}), damit es danach fragen
 * kann; sonst null.
 */
export async function finishRecord(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  end: RecordEnd,
): Promise<{ number: number; incidentToClose: DeviceIncident | null }> {
  if (typeof end !== "object" || end === null) {
    throw new ValidationError("Unbekannte Abschlussart.");
  }
  const finished =
    "handOverTo" in end
      ? await handOverRecord(ctx, device, recordId, String(end.handOverTo))
      : await closeRecord(ctx, device, recordId, end);
  return {
    number: finished.number,
    incidentToClose: finished.incidentId
      ? await closableIncident(ctx, device, finished.incidentId)
      : null,
  };
}

/**
 * Der Einsatz, wenn ihn dieses Gerät abschließen darf, sonst null: ein
 * Helfergerät, dessen Fahrzeug dem offenen Einsatz zugewiesen ist, in einem
 * Rahmeneinsatz (nicht im Einzeleinsatz, der über die Lageführung endet), der
 * selbst ein Protokoll zu diesem Einsatz geführt hat, und kein Protokoll zu
 * diesem Einsatz ist noch offen bei einem Helfer. An eine UHS übergebene
 * zählen nicht: Die UHS versorgt weiter, der Einsatz vor Ort ist vorbei.
 */
export async function closableIncident(
  ctx: PatientContext,
  device: PatientDevice,
  incidentId: string,
): Promise<DeviceIncident | null> {
  assertUuid(incidentId);
  if (device.kind !== "helfer" || device.vehicle?.incidentId !== incidentId) {
    return null;
  }
  const incident = (await deviceIncidents(ctx.db, device)).find(
    (i) => i.id === incidentId,
  );
  if (!incident) return null;
  const { rows: kinds } = await ctx.db.query<{ kind: string }>(
    "SELECT kind FROM frame_operations WHERE id = $1",
    [device.frameOperationId],
  );
  if (kinds[0]?.kind === "single") return null;
  const { rows } = await ctx.pdb.query<{ own: boolean; open_here: boolean }>(
    `SELECT
       EXISTS (SELECT 1 FROM patient.records r
                 JOIN patient.record_holders h ON h.record_id = r.id
                WHERE r.incident_id = $1 AND r.frame_operation_id = $3
                  AND h.device_id = $2) AS own,
       EXISTS (SELECT 1 FROM patient.records r
                 JOIN patient.record_holders h
                   ON h.record_id = r.id AND h.until IS NULL
                WHERE r.incident_id = $1 AND r.frame_operation_id = $3
                  AND r.status = 'offen'
                  AND h.device_id IS NOT NULL) AS open_here`,
    [incidentId, device.id, device.frameOperationId],
  );
  return rows[0].own && !rows[0].open_here ? incident : null;
}

/**
 * Schließt am Helfergerät den Einsatz seines Fahrzeugs ab, nach dem
 * Abschluss eines Protokolls (siehe {@link closableIncident}); das Fahrzeug
 * kehrt damit in den Pool zurück. Im ETB steht der Helfer als Urheber.
 */
export async function closeIncidentFromDevice(
  ctx: PatientContext,
  device: PatientDevice,
  incidentId: string,
): Promise<void> {
  const incident = await closableIncident(ctx, device, incidentId);
  if (!incident) {
    throw new ValidationError(
      "Diesen Einsatz kann dieses Gerät nicht abschließen.",
    );
  }
  await closeIncident(ctx.db, { id: incident.id, actor: deviceActor(device) });
}

/** Schreibt einen Nachtrag an ein abgeschlossenes Protokoll (Entscheidung 13). */
export async function addRecordAddendum(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  text: unknown,
): Promise<void> {
  const now = ctx.now ?? new Date();
  if (typeof text !== "string" || !text.trim()) {
    throw new ValidationError("Der Nachtrag ist leer.");
  }
  if (text.length > ADDENDUM_MAX) {
    throw new ValidationError(
      `Der Nachtrag ist länger als ${ADDENDUM_MAX} Zeichen.`,
    );
  }
  const actor = writer(device);
  await ctx.pdb.transaction(async (tx) => {
    const { row, access } = await lockForDevice(tx, device, recordId, now);
    if (!access.addend) {
      throw new ValidationError(
        "Ein Nachtrag geht nur an ein abgeschlossenes Protokoll.",
      );
    }
    await tx.query(
      `INSERT INTO patient.record_addenda (id, record_id, text, created_by, device)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        randomUUID(),
        row.id,
        await sealPatientData(
          ctx.keys,
          row.frame_operation_id,
          text.trim(),
          addendumContext(row.id),
        ),
        actor.name,
        actor.device,
      ],
    );
  });
}
