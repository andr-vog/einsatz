import { createHash } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { loadArchiveContent } from "./archive-content";
import { ARCHIVE_PDFA, renderArchivePdf } from "./archive-pdf";

/** Was über das Archiv eines Rahmeneinsatzes bekannt ist, ohne das PDF. */
export interface ArchiveInfo {
  createdAt: Date;
  createdBy: string | null;
  sha256: string;
  size: number;
}

/** Was die Oberfläche meldet, wenn das Archiv-PDF nicht entstehen konnte. */
export const ARCHIVE_FAILED =
  "Der Rahmeneinsatz ist abgeschlossen, aber das Archiv-PDF ließ sich nicht erzeugen. Bitte „Archiv erzeugen“ erneut versuchen.";

/** Wenn nur PDF/A von Patientenprotokollen fehlen; das Archiv-PDF steht. */
export const RECORD_ARCHIVES_FAILED =
  "Der Rahmeneinsatz ist abgeschlossen und das Archiv-PDF erzeugt, aber nicht jedes Patientenprotokoll ließ sich als PDF/A ablegen. Bitte „Archiv erzeugen“ erneut versuchen; klappt es wieder nicht, steht der Grund im Systemprotokoll.";

/**
 * Erzeugt das PDF/A-Archiv eines abgeschlossenen Rahmeneinsatzes, speichert
 * es mit seiner SHA-256-Prüfsumme und vermerkt beides im technischen
 * Einsatzprotokoll. Gibt es schon eines, bleibt es, wie es ist: Das Archiv
 * entsteht genau einmal. Scheitert die Erzeugung, steht das im Protokoll und
 * der Fehler fliegt weiter; der Rahmeneinsatz bleibt abgeschlossen.
 */
export async function createArchive(
  db: Db,
  frameOperationId: string,
  actor: string | null,
  /** Die Patienten-Datenbank für die Kennzahlen der UHS; ohne keine. */
  pdb: Queryable | null = null,
): Promise<ArchiveInfo> {
  assertUuid(frameOperationId);
  const existing = await getArchiveInfo(db, frameOperationId);
  if (existing) return existing;
  let pdf: Buffer;
  try {
    const content = await loadArchiveContent(db, frameOperationId, pdb);
    pdf = await renderArchivePdf(content, new Date());
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    await appendLogEntry(db, {
      frameOperationId,
      kind: "archiv-fehlgeschlagen",
      actor,
      text: "Archiv-PDF konnte nicht erzeugt werden",
    });
    throw error;
  }
  const sha256 = createHash("sha256").update(pdf).digest("hex");
  return db.transaction(async (tx) => {
    // Zwei gleichzeitige Erzeugungen: Die zweite findet das erste Archiv.
    await tx.query("SELECT 1 FROM frame_operations WHERE id = $1 FOR UPDATE", [
      frameOperationId,
    ]);
    const raced = await getArchiveInfo(tx, frameOperationId);
    if (raced) return raced;
    const {
      rows: [row],
    } = await tx.query<{ created_at: Date }>(
      `INSERT INTO frame_operation_archives (frame_operation_id, created_by, sha256, pdf)
       VALUES ($1, $2, $3, $4) RETURNING created_at`,
      [frameOperationId, actor, sha256, pdf],
    );
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "archiv-erzeugt",
      actor,
      text: `Archiv erzeugt (${ARCHIVE_PDFA}, ${pdf.length} Bytes, SHA-256 ${sha256})`,
    });
    return {
      createdAt: new Date(row.created_at),
      createdBy: actor,
      sha256,
      size: pdf.length,
    };
  });
}

export async function getArchiveInfo(
  db: Queryable,
  frameOperationId: string,
): Promise<ArchiveInfo | null> {
  const { rows } = await db.query<{
    created_at: Date;
    created_by: string | null;
    sha256: string;
    size: number;
  }>(
    `SELECT created_at, created_by, sha256, octet_length(pdf) AS size
       FROM frame_operation_archives WHERE frame_operation_id = $1`,
    [frameOperationId],
  );
  const row = rows[0];
  return row
    ? {
        createdAt: new Date(row.created_at),
        createdBy: row.created_by,
        sha256: row.sha256,
        size: Number(row.size),
      }
    : null;
}

/** Das gespeicherte Archiv-PDF eines Rahmeneinsatzes, falls es eines gibt. */
export async function readArchivePdf(
  db: Queryable,
  frameOperationId: string,
): Promise<{ pdf: Buffer; sha256: string; name: string } | null> {
  const { rows } = await db.query<{
    pdf: Buffer;
    sha256: string;
    name: string;
  }>(
    `SELECT a.pdf, a.sha256, o.name
       FROM frame_operation_archives a
       JOIN frame_operations o ON o.id = a.frame_operation_id
      WHERE a.frame_operation_id = $1`,
    [frameOperationId],
  );
  return rows[0] ?? null;
}

/**
 * Der Dateiname des Archivs nur aus druckbarem ASCII, für Browser ohne
 * `filename*`; ohne Anführungszeichen und Trenner, also ohne Header-Injection.
 */
export function archiveFileName(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/["\\/;:*?<>|]/g, "")
    .trim();
  return `${ascii || "Rahmeneinsatz"} - Archiv.pdf`;
}
