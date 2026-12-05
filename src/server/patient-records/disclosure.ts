import type { ProtocolKind } from "@/patient-records/field-catalog";
import type { AuthenticatedUser } from "@/server/auth/users";
import {
  getFrameOperation,
  listFrameOperations,
} from "@/server/frame-operations/frame-operations";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { openPatientData } from "./patient-crypto";
import { listRecordReads, logRecordRead } from "./read-log";
import { recordArchiveFileName } from "./record-archives";
import { renderRecordPdf } from "./record-pdf";
import {
  type PatientContext,
  readRecord,
  userReadsRecords,
  valueContext,
} from "./records";

/**
 * Auskunft an Patienten (Spezifikation 20, Entscheidung 13, Voraussetzung
 * 7): Admin oder Führung suchen die Protokolle eines Patienten über alle
 * Rahmeneinsätze und geben je Protokoll ein PDF mit Inhalt und
 * Lesezugriffen heraus. Berichtigung nur als Nachtrag. Ein Admin sucht nur in
 * beendeten Rahmeneinsätzen, wie er auch nur dort liest (Entscheidung 14).
 */

export interface DisclosureViewer {
  user: AuthenticatedUser;
  /** Das Gerät im Lesezugriffs-Protokoll, etwa „Browser 3f9a1c2e“. */
  browser: string;
}

export interface PatientQuery {
  nachname: string;
  vorname?: string;
  /** `YYYY-MM-DD` */
  geburtsdatum?: string;
}

export interface PatientRecordHit {
  frameOperationId: string;
  frameOperationName: string;
  number: number;
  kind: ProtocolKind;
  createdAt: Date;
  name: string;
  birthDate: string | null;
}

const NAME_KEYS = [
  "personalien.vorname",
  "personalien.nachname",
  "personalien.geburtsdatum",
];

/** Für den Vergleich: ohne Groß/klein, Akzente und überzählige Leerzeichen. */
const normalized = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function assertQuery(query: PatientQuery): Required<PatientQuery> {
  const text = (value: unknown, label: string) => {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string" || value.length > 200) {
      throw new ValidationError(`${label} ist ungültig.`);
    }
    return value;
  };
  const nachname = text(query.nachname, "Der Nachname");
  if (normalized(nachname).length < 2) {
    throw new ValidationError("Der Nachname braucht mindestens zwei Zeichen.");
  }
  const geburtsdatum = text(query.geburtsdatum, "Das Geburtsdatum").trim();
  if (geburtsdatum && !/^\d{4}-\d{2}-\d{2}$/.test(geburtsdatum)) {
    throw new ValidationError("Das Geburtsdatum ist ungültig.");
  }
  return {
    nachname,
    vorname: text(query.vorname, "Der Vorname"),
    geburtsdatum,
  };
}

function assertMayDisclose(user: AuthenticatedUser): void {
  if (user.role !== "admin" && user.role !== "fuehrung") {
    throw new ValidationError("Auskunft geben nur Admin und Führung.");
  }
}

/**
 * Die Protokolle, deren Patient zum Nachnamen passt, eingeengt durch Vorname
 * und Geburtsdatum; neueste Rahmeneinsätze zuerst. Jeder angezeigte Treffer
 * steht im Lesezugriffs-Protokoll, die Suche selbst ohne Suchbegriff im
 * Systemprotokoll.
 */
export async function findPatientRecords(
  ctx: PatientContext,
  viewer: DisclosureViewer,
  query: PatientQuery,
): Promise<PatientRecordHit[]> {
  assertMayDisclose(viewer.user);
  const wanted = assertQuery(query);
  const frameOperations = (await listFrameOperations(ctx.db)).filter((f) =>
    userReadsRecords(viewer.user.role, f.status === "closed"),
  );
  const { rows: records } = await ctx.pdb.query<{
    id: string;
    frame_operation_id: string;
    number: number;
    kind: ProtocolKind;
    created_at: Date | string;
  }>(
    `SELECT id, frame_operation_id, number, kind, created_at FROM patient.records
      WHERE frame_operation_id = ANY($1::uuid[]) ORDER BY number`,
    [frameOperations.map((f) => f.id)],
  );
  const { rows: values } = await ctx.pdb.query<{
    record_id: string;
    key: string;
    value: string;
  }>(
    `SELECT DISTINCT ON (record_id, key) record_id, key, value
       FROM patient.record_values
      WHERE record_id = ANY($1::uuid[]) AND key = ANY($2::text[])
      ORDER BY record_id, key, changed_at DESC, id DESC`,
    [records.map((r) => r.id), NAME_KEYS],
  );

  const hits: PatientRecordHit[] = [];
  for (const frameOperation of frameOperations) {
    for (const record of records) {
      if (record.frame_operation_id !== frameOperation.id) continue;
      const person: Record<string, string> = {};
      for (const row of values) {
        if (row.record_id !== record.id) continue;
        const value = JSON.parse(
          await openPatientData(
            ctx.keys,
            frameOperation.id,
            row.value,
            valueContext(record.id, row.key),
          ),
        );
        if (typeof value === "string") person[row.key] = value.trim();
      }
      const nachname = person["personalien.nachname"] ?? "";
      const vorname = person["personalien.vorname"] ?? "";
      const birthDate = person["personalien.geburtsdatum"] || null;
      if (normalized(nachname) !== normalized(wanted.nachname)) continue;
      if (
        wanted.vorname.trim() &&
        normalized(vorname) !== normalized(wanted.vorname)
      ) {
        continue;
      }
      if (wanted.geburtsdatum && birthDate !== wanted.geburtsdatum) continue;
      await logRecordRead(
        ctx.pdb,
        record.id,
        {
          name: viewer.user.username,
          userId: viewer.user.id,
          device: viewer.browser,
        },
        ctx.now,
      );
      hits.push({
        frameOperationId: frameOperation.id,
        frameOperationName: frameOperation.name,
        number: record.number,
        kind: record.kind,
        createdAt: new Date(record.created_at),
        name: [vorname, nachname].filter(Boolean).join(" "),
        birthDate,
      });
    }
  }
  await appendSystemLogEntry(ctx.db, {
    kind: "patientenauskunft",
    actor: viewer.user.username,
    text: `Auskunft: Patientenprotokolle gesucht, ${hits.length} Treffer`,
  });
  return hits;
}

/**
 * Die Auskunft über ein Protokoll als PDF: das ganze Protokoll und alle
 * Lesezugriffe darauf. Selbst ein Lesezugriff; null, wenn der Nutzer das
 * Protokoll nicht lesen darf.
 */
export async function disclosurePdf(
  ctx: PatientContext,
  viewer: DisclosureViewer,
  frameOperationId: string,
  number: number,
): Promise<{
  pdf: Buffer;
  fileName: string;
  frameOperationName: string;
} | null> {
  assertMayDisclose(viewer.user);
  const frameOperation = await getFrameOperation(ctx.db, frameOperationId);
  if (!frameOperation) return null;
  const record = await readRecord(
    ctx,
    { kind: "user", ...viewer, frameOperationId },
    number,
  );
  if (!record) return null;
  const pdf = await renderRecordPdf(
    {
      frameOperationNumber: frameOperation.number,
      frameOperationName: frameOperation.name,
      record,
      reads: await listRecordReads(ctx.pdb, record.id),
      frameOperationClosed: frameOperation.status === "closed",
    },
    ctx.now ?? new Date(),
  );
  return {
    pdf,
    fileName: `Auskunft ${recordArchiveFileName(frameOperation.name, number)}`,
    frameOperationName: frameOperation.name,
  };
}
