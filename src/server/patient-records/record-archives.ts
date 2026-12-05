import { createHash } from "node:crypto";
import { recordLabel } from "@/patient-records/closures";
import type { Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  type FrameOperation,
  getFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { assertUuid, ValidationError } from "@/server/validation";
import { openPatientData, sealPatientData } from "./patient-crypto";
import { logRecordRead } from "./read-log";
import { renderRecordPdf } from "./record-pdf";
import {
  type PatientContext,
  type RecordViewer,
  readRecordForArchive,
  userReadsRecords,
} from "./records";

/**
 * Die Ablage der Patientenprotokolle (Spezifikation 20, Entscheidung 19):
 * Bei Ende des Rahmeneinsatzes entsteht je Protokoll ein PDF/A mit
 * Unterschriften, verschlüsselt im Schema `patient` gespeichert. Admin und
 * Führung laden es herunter und legen es revisionssicher außerhalb der
 * Anwendung ab; jedes Herunterladen steht im Lesezugriffs-Protokoll. Nicht im
 * allgemeinen Archiv des Rahmeneinsatzes.
 */

/** Was über das PDF/A eines Protokolls bekannt ist, ohne Inhalt. */
export interface RecordArchiveInfo {
  recordId: string;
  number: number;
  createdAt: Date;
  sha256: string;
  size: number;
}

export interface RecordArchive {
  frameOperationName: string;
  number: number;
  pdf: Buffer;
  sha256: string;
  /** Nur druckbares ASCII, etwa „Stadtlauf - P 12.pdf“. */
  fileName: string;
}

const archiveContext = (recordId: string) => `record-archive:${recordId}`;

/** Ein Dateiname nur aus druckbarem ASCII, ohne Trenner und Anführungszeichen. */
export function recordArchiveFileName(
  frameOperationName: string,
  number: number,
): string {
  const ascii = frameOperationName
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/["\\/;:*?<>|]/g, "")
    .trim();
  return `${ascii || "Rahmeneinsatz"} - ${recordLabel(number)}.pdf`;
}

async function closedFrameOperation(ctx: PatientContext, id: string) {
  const frameOperation = await getFrameOperation(ctx.db, id);
  return frameOperation?.status === "closed" ? frameOperation : null;
}

/**
 * Setzt für jedes Protokoll des abgeschlossenen Rahmeneinsatzes, das noch
 * keines hat, das PDF/A und speichert es; liefert, wie viele neu sind. Läuft
 * beim Abschluss und mit „Archiv erzeugen“ erneut, ohne Vorhandenes
 * anzufassen. Ein Protokoll, das sich nicht setzen lässt, hält die übrigen
 * nicht auf; danach scheitert der Aufruf mit seiner Nummer. Das technische
 * Einsatzprotokoll erfährt nur Zahl und Nummern.
 */
export async function createRecordArchives(
  ctx: PatientContext,
  frameOperationId: string,
  actor: string,
): Promise<number> {
  assertUuid(frameOperationId);
  const frameOperation = await closedFrameOperation(ctx, frameOperationId);
  if (!frameOperation) {
    throw new ValidationError(
      "Das PDF/A der Patientenprotokolle entsteht erst nach dem Ende des Rahmeneinsatzes.",
    );
  }
  const { rows } = await ctx.pdb.query<{ id: string; number: number }>(
    `SELECT r.id, r.number FROM patient.records r
      WHERE r.frame_operation_id = $1
        AND NOT EXISTS (SELECT 1 FROM patient.record_archives a WHERE a.record_id = r.id)
      ORDER BY r.number`,
    [frameOperationId],
  );
  let created = 0;
  const failed: { number: number; error: unknown }[] = [];
  for (const { id, number } of rows) {
    try {
      created += await archiveRecord(ctx, frameOperation, id, actor);
    } catch (error) {
      failed.push({ number, error });
    }
  }
  if (created > 0) {
    await appendLogEntry(ctx.db, {
      frameOperationId,
      kind: "patientenprotokolle-abgelegt",
      actor,
      text: `${created} Patientenprotokolle als PDF/A abgelegt`,
    });
  }
  if (failed.length > 0) {
    const missing = failed.map((f) => recordLabel(f.number)).join(", ");
    await appendLogEntry(ctx.db, {
      frameOperationId,
      kind: "patientenablage-fehlgeschlagen",
      actor,
      text: `PDF/A der Patientenprotokolle unvollständig (${created} von ${rows.length} erzeugt, fehlt: ${missing})`,
    });
    throw new Error(`PDF/A nicht erzeugt für ${missing}`, {
      cause: failed[0].error,
    });
  }
  return created;
}

/** Setzt, verschlüsselt und speichert das PDF/A eines Protokolls; 1, wenn neu. */
async function archiveRecord(
  ctx: PatientContext,
  frameOperation: FrameOperation,
  id: string,
  actor: string,
): Promise<number> {
  const record = await readRecordForArchive(ctx, id);
  const pdf = await renderRecordPdf(
    {
      frameOperationNumber: frameOperation.number,
      frameOperationName: frameOperation.name,
      record,
    },
    ctx.now ?? new Date(),
  );
  const sealed = await sealPatientData(
    ctx.keys,
    frameOperation.id,
    pdf.toString("base64"),
    archiveContext(id),
  );
  const { rows } = await ctx.pdb.query(
    `INSERT INTO patient.record_archives (record_id, created_by, sha256, size, pdf)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT (record_id) DO NOTHING
     RETURNING record_id`,
    [
      id,
      actor,
      createHash("sha256").update(pdf).digest("hex"),
      pdf.length,
      sealed,
    ],
  );
  return rows.length;
}

/** Die PDF/A des Rahmeneinsatzes nach Nummer, ohne Inhalt und ohne Lesezugriff. */
export async function listRecordArchives(
  pdb: Queryable,
  frameOperationId: string,
): Promise<RecordArchiveInfo[]> {
  assertUuid(frameOperationId);
  const { rows } = await pdb.query<{
    record_id: string;
    number: number;
    created_at: Date | string;
    sha256: string;
    size: number;
  }>(
    `SELECT a.record_id, r.number, a.created_at, a.sha256, a.size
       FROM patient.record_archives a
       JOIN patient.records r ON r.id = a.record_id
      WHERE r.frame_operation_id = $1 ORDER BY r.number`,
    [frameOperationId],
  );
  return rows.map((row) => ({
    recordId: row.record_id,
    number: row.number,
    createdAt: new Date(row.created_at),
    sha256: row.sha256,
    size: row.size,
  }));
}

type UserViewer = Extract<RecordViewer, { kind: "user" }>;

/** Ob der Nutzer die Ablage lesen darf: Admin und Führung nach dem Ende. */
async function mayReadArchives(ctx: PatientContext, viewer: UserViewer) {
  assertUuid(viewer.frameOperationId);
  const frameOperation = await closedFrameOperation(
    ctx,
    viewer.frameOperationId,
  );
  return frameOperation && userReadsRecords(viewer.user.role, true)
    ? frameOperation
    : null;
}

async function openArchives(
  ctx: PatientContext,
  viewer: UserViewer,
  frameOperationName: string,
  number: number | null,
): Promise<RecordArchive[]> {
  const { rows } = await ctx.pdb.query<{
    record_id: string;
    number: number;
    sha256: string;
    pdf: string;
  }>(
    `SELECT a.record_id, r.number, a.sha256, a.pdf
       FROM patient.record_archives a
       JOIN patient.records r ON r.id = a.record_id
      WHERE r.frame_operation_id = $1 AND ($2::int IS NULL OR r.number = $2)
      ORDER BY r.number`,
    [viewer.frameOperationId, number],
  );
  const archives: RecordArchive[] = [];
  for (const row of rows) {
    await logRecordRead(
      ctx.pdb,
      row.record_id,
      {
        name: viewer.user.username,
        userId: viewer.user.id,
        device: viewer.browser,
      },
      ctx.now,
    );
    const pdf = Buffer.from(
      await openPatientData(
        ctx.keys,
        viewer.frameOperationId,
        row.pdf,
        archiveContext(row.record_id),
      ),
      "base64",
    );
    archives.push({
      frameOperationName,
      number: row.number,
      pdf,
      sha256: row.sha256,
      fileName: recordArchiveFileName(frameOperationName, row.number),
    });
  }
  return archives;
}

/**
 * Das PDF/A eines Protokolls zum Herunterladen, für Admin und Führung nach
 * dem Ende des Rahmeneinsatzes; der Zugriff steht im Lesezugriffs-Protokoll.
 * Sonst null.
 */
export async function readRecordArchive(
  ctx: PatientContext,
  viewer: UserViewer,
  number: number,
): Promise<RecordArchive | null> {
  if (!Number.isSafeInteger(number) || number < 1) return null;
  const frameOperation = await mayReadArchives(ctx, viewer);
  if (!frameOperation) return null;
  const [archive] = await openArchives(
    ctx,
    viewer,
    frameOperation.name,
    number,
  );
  return archive ?? null;
}

/** Alle PDF/A des Rahmeneinsatzes für die Ablage; jeder Zugriff protokolliert. */
export async function readAllRecordArchives(
  ctx: PatientContext,
  viewer: UserViewer,
): Promise<RecordArchive[] | null> {
  const frameOperation = await mayReadArchives(ctx, viewer);
  if (!frameOperation) return null;
  return openArchives(ctx, viewer, frameOperation.name, null);
}
