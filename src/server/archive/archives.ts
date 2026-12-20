import { createHash } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { loadArchiveContent } from "./archive-content";
import { ARCHIVE_PDFA, renderArchivePdf } from "./archive-pdf";

/** Was über das Archiv eines Rahmeneinsatzes bekannt ist, ohne das PDF. */
export interface ArchiveInfo {
  /** Die neueste Fassung, ab 1; eine weitere entsteht nur nach einem Nachtrag. */
  version: number;
  createdAt: Date;
  createdBy: string | null;
  sha256: string;
  size: number;
  /**
   * Nach dieser Fassung kam noch ein ETB-Eintrag an (Nachtrag nach
   * Abschluss): „Archiv erzeugen“ macht eine weitere.
   */
  outdated: boolean;
  /** Bis zu diesem Zeitpunkt enthält die Fassung das ETB sicher. */
  contentAsOf: Date;
}

/**
 * So oft macht {@link createArchive} eine weitere Fassung, wenn während der
 * Erzeugung noch ein Nachtrag ankam; danach bleibt es bei „veraltet“, und
 * „Archiv erzeugen“ holt den Rest nach.
 */
const ARCHIVE_ATTEMPTS = 3;

/** Was die Oberfläche meldet, wenn das Archiv-PDF nicht entstehen konnte. */
export const ARCHIVE_FAILED =
  "Der Rahmeneinsatz ist abgeschlossen, aber das Archiv-PDF ließ sich nicht erzeugen. Bitte „Archiv erzeugen“ erneut versuchen.";

/** Wenn nur PDF/A von Patientenprotokollen fehlen; das Archiv-PDF steht. */
export const RECORD_ARCHIVES_FAILED =
  "Der Rahmeneinsatz ist abgeschlossen und das Archiv-PDF erzeugt, aber nicht jedes Patientenprotokoll ließ sich als PDF/A ablegen. Unter „Patientenprotokolle“ → „Ablage (PDF/A)“ mit „PDF/A erzeugen“ erneut versuchen; klappt es wieder nicht, steht der Grund im Systemprotokoll.";

/**
 * Erzeugt das PDF/A-Archiv eines abgeschlossenen Rahmeneinsatzes, speichert
 * es mit seiner SHA-256-Prüfsumme und vermerkt beides im technischen
 * Einsatzprotokoll. Gibt es schon eines, bleibt es, wie es ist; nur wenn
 * danach noch ein Eintrag nachgetragen wurde, entsteht eine weitere Fassung,
 * und die früheren bleiben unverändert stehen. Scheitert die Erzeugung, steht
 * das im Protokoll und der Fehler fliegt weiter; der Rahmeneinsatz bleibt
 * abgeschlossen.
 */
export async function createArchive(
  db: Db,
  frameOperationId: string,
  actor: string | null,
  /** Die Patienten-Datenbank für die Kennzahlen der UHS; ohne keine. */
  pdb: Queryable | null = null,
): Promise<ArchiveInfo> {
  assertUuid(frameOperationId);
  let archive = await getArchiveInfo(db, frameOperationId);
  for (let attempt = 0; attempt < ARCHIVE_ATTEMPTS; attempt++) {
    if (archive && !archive.outdated) return archive;
    archive = await createArchiveOnce(db, frameOperationId, actor, pdb);
  }
  return archive as ArchiveInfo;
}

/**
 * Eine Fassung aus dem jetzigen Stand. Kam während der Erzeugung ein
 * Nachtrag an, ist sie schon wieder veraltet; das sagt ihr `outdated`.
 */
async function createArchiveOnce(
  db: Db,
  frameOperationId: string,
  actor: string | null,
  pdb: Queryable | null,
): Promise<ArchiveInfo> {
  let pdf: Buffer;
  let contentAsOf: Date;
  try {
    contentAsOf = await settledNow(db, frameOperationId);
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
    // Zwei gleichzeitige Erzeugungen: Die zweite findet das erste Archiv und
    // nimmt es, wenn es aktuell ist oder mindestens so viel enthält wie ihr
    // eigenes PDF. Enthält ihres mehr (ein Nachtrag kam dazwischen), wird es
    // die nächste Fassung.
    await tx.query("SELECT 1 FROM frame_operations WHERE id = $1 FOR UPDATE", [
      frameOperationId,
    ]);
    const raced = await getArchiveInfo(tx, frameOperationId);
    if (
      raced &&
      (!raced.outdated || raced.contentAsOf.getTime() >= contentAsOf.getTime())
    )
      return raced;
    const version = (raced?.version ?? 0) + 1;
    await tx.query(
      `INSERT INTO frame_operation_archives
         (frame_operation_id, version, created_by, sha256, pdf, content_as_of)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [frameOperationId, version, actor, sha256, pdf, contentAsOf],
    );
    const what = `${ARCHIVE_PDFA}, ${pdf.length} Bytes, SHA-256 ${sha256}`;
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "archiv-erzeugt",
      actor,
      text:
        version === 1
          ? `Archiv erzeugt (${what})`
          : `Archiv neu erzeugt, Fassung ${version} nach Nachtrag (${what})`,
    });
    return (await getArchiveInfo(tx, frameOperationId)) as ArchiveInfo;
  });
}

/**
 * Nach einem Nachtrag nach Abschluss: macht die nächste Fassung des Archivs.
 * Scheitert das, bleibt der Eintrag trotzdem gespeichert; das Protokoll
 * vermerkt es, und „Archiv erzeugen“ holt die Fassung nach.
 */
export async function archiveAfterLateEntry(
  db: Db,
  frameOperationId: string,
  actor: string | null,
  pdb: Queryable | null = null,
): Promise<void> {
  try {
    await createArchive(db, frameOperationId, actor, pdb);
  } catch (error) {
    console.error("Archiv nach Nachtrag nicht erzeugt", error);
  }
}

/**
 * Die Uhrzeit, bis zu der das Archiv das ETB sicher enthält: genommen unter
 * der Sperre des Rahmeneinsatzes, also erst, wenn jeder gerade laufende
 * Eintrag (der sie hält) gespeichert ist.
 */
async function settledNow(db: Queryable, frameOperationId: string) {
  const { rows } = await db.query<{ now: Date }>(
    `SELECT clock_timestamp() AS now FROM frame_operations
      WHERE id = $1 FOR SHARE`,
    [frameOperationId],
  );
  return new Date(rows[0]?.now ?? Date.now());
}

/** Die neueste Fassung des Archivs, oder null, solange es keines gibt. */
export async function getArchiveInfo(
  db: Queryable,
  frameOperationId: string,
): Promise<ArchiveInfo | null> {
  const { rows } = await db.query<{
    version: number;
    created_at: Date;
    created_by: string | null;
    sha256: string;
    size: number;
    outdated: boolean;
    content_as_of: Date;
  }>(
    `SELECT a.version, a.created_at, a.created_by, a.sha256,
            COALESCE(a.content_as_of, a.created_at) AS content_as_of,
            octet_length(a.pdf) AS size,
            EXISTS (SELECT 1 FROM journal_entries e
                     WHERE e.frame_operation_id = a.frame_operation_id
                       AND e.created_at > COALESCE(a.content_as_of, a.created_at))
              AS outdated
       FROM frame_operation_archives a
      WHERE a.frame_operation_id = $1
      ORDER BY a.version DESC LIMIT 1`,
    [frameOperationId],
  );
  const row = rows[0];
  return row
    ? {
        version: row.version,
        createdAt: new Date(row.created_at),
        createdBy: row.created_by,
        sha256: row.sha256,
        size: Number(row.size),
        outdated: row.outdated,
        contentAsOf: new Date(row.content_as_of),
      }
    : null;
}

/**
 * Das gespeicherte Archiv-PDF eines Rahmeneinsatzes, falls es eines gibt: die
 * neueste Fassung oder die mit `version`. PDF, Fassung und `outdated` kommen
 * aus derselben Abfrage, beschreiben also sicher dieselbe Fassung: Wer
 * verschickt oder anzeigt, prüft genau das PDF, das er in der Hand hält.
 */
export async function readArchivePdf(
  db: Queryable,
  frameOperationId: string,
  version?: number,
): Promise<{
  pdf: Buffer;
  sha256: string;
  name: string;
  version: number;
  /** Nach dieser Fassung kam noch ein ETB-Eintrag an. */
  outdated: boolean;
} | null> {
  const { rows } = await db.query<{
    pdf: Buffer;
    sha256: string;
    name: string;
    version: number;
    outdated: boolean;
  }>(
    `SELECT a.pdf, a.sha256, o.name, a.version,
            EXISTS (SELECT 1 FROM journal_entries e
                     WHERE e.frame_operation_id = a.frame_operation_id
                       AND e.created_at > COALESCE(a.content_as_of, a.created_at))
              AS outdated
       FROM frame_operation_archives a
       JOIN frame_operations o ON o.id = a.frame_operation_id
      WHERE a.frame_operation_id = $1 AND ($2::integer IS NULL OR a.version = $2)
      ORDER BY a.version DESC LIMIT 1`,
    [frameOperationId, version ?? null],
  );
  return rows[0] ?? null;
}

/**
 * Wie eine Fassung heißt, wenn sie das Haus verlässt (Dateiname, Versand):
 * immer mit Fassungsnummer, und wenn danach noch ein Nachtrag kam, mit dem
 * Hinweis darauf.
 */
export function archiveVersionName(archive: {
  name: string;
  version: number;
  outdated: boolean;
}): string {
  return `${archive.name} (Fassung ${archive.version}${
    archive.outdated ? ", ohne letzten Nachtrag" : ""
  })`;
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
