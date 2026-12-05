import { loadInterimContent } from "@/server/archive/archive-content";
import { renderArchivePdf } from "@/server/archive/archive-pdf";
import { archiveFileName } from "@/server/archive/archives";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { ValidationError } from "@/server/validation";

/**
 * Liefert das ETB eines laufenden Rahmeneinsatzes als PDF zum Herunterladen,
 * bei jedem Aufruf frisch erzeugt und nicht gespeichert: für den Rückfall auf
 * Papier, falls der Server ausfällt. Das Archiv bleibt das PDF beim Abschluss.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!isUuid(id)) return new Response(null, { status: 404 });
  let pdf: Buffer;
  let name: string;
  try {
    const content = await loadInterimContent(getDb(), id);
    name = content.name;
    pdf = await renderArchivePdf(content, new Date(), { interim: true });
  } catch (error) {
    if (error instanceof ValidationError) {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
  const fileName = archiveFileName(name).replace(
    / - Archiv\.pdf$/,
    " - ETB Zwischenstand.pdf",
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(`${name} – ETB Zwischenstand.pdf`)}`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "private, no-store",
    },
  });
}
