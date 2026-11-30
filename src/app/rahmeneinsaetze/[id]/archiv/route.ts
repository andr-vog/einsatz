import { archiveFileName, readArchivePdf } from "@/server/archive/archives";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";

/** Liefert das Archiv-PDF eines abgeschlossenen Rahmeneinsatzes zum Herunterladen. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await requireFrameOperationRight("einsätze-mitarbeiten", id);
  const archive = isUuid(id) ? await readArchivePdf(getDb(), id) : null;
  if (!archive) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(archive.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${archiveFileName(archive.name)}"; filename*=UTF-8''${encodeURIComponent(`${archive.name} – Archiv.pdf`)}`,
      "Content-Length": String(archive.pdf.length),
      "Cache-Control": "private, no-store",
      "X-Content-SHA256": archive.sha256,
    },
  });
}
