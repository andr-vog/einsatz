import { archiveFileName, readArchivePdf } from "@/server/archive/archives";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";

/**
 * Liefert das Archiv-PDF eines abgeschlossenen Rahmeneinsatzes zum
 * Herunterladen: die neueste Fassung, mit `?fassung=1` eine frühere.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await requireFrameOperationRight("einsätze-mitarbeiten", id);
  const asked = new URL(request.url).searchParams.get("fassung");
  const version = asked === null ? undefined : Number(asked);
  if (version !== undefined && !(Number.isSafeInteger(version) && version >= 1))
    return new Response(null, { status: 404 });
  const archive = isUuid(id)
    ? await readArchivePdf(getDb(), id, version)
    : null;
  if (!archive) return new Response(null, { status: 404 });
  const name =
    archive.version > 1
      ? `${archive.name} (Fassung ${archive.version})`
      : archive.name;
  return new Response(new Uint8Array(archive.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${archiveFileName(name)}"; filename*=UTF-8''${encodeURIComponent(`${name} – Archiv.pdf`)}`,
      "Content-Length": String(archive.pdf.length),
      "Cache-Control": "private, no-store",
      "X-Content-SHA256": archive.sha256,
    },
  });
}
