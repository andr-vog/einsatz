import { archiveFileName } from "@/server/archive/archives";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listTracks } from "@/server/tracks/track-points";
import { tracksToGpx } from "@/tracks/gpx";

/** Die Fahrzeugspuren eines Rahmeneinsatzes als GPX zum Herunterladen. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await requireFrameOperationRight("einsätze-führen", id);
  const frameOperation = isUuid(id)
    ? await getFrameOperation(getDb(), id)
    : null;
  if (!frameOperation) return new Response(null, { status: 404 });
  const name = `${frameOperation.number} ${frameOperation.name}`;
  const gpx = tracksToGpx(name, await listTracks(getDb(), id));
  const ascii = archiveFileName(name).replace(/ - Archiv\.pdf$/, "");
  return new Response(gpx, {
    headers: {
      "Content-Type": "application/gpx+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ascii} - Fahrzeugspuren.gpx"; filename*=UTF-8''${encodeURIComponent(`${name} – Fahrzeugspuren.gpx`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
