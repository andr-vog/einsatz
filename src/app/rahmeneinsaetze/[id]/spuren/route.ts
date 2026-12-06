import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { listTracks } from "@/server/tracks/track-points";

/**
 * Die Fahrzeugspuren eines Rahmeneinsatzes für die Lagekarte, als JSON. Die
 * Karte holt sie nur, solange „Fahrzeugspuren“ eingeschaltet ist.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!isUuid(id)) return new Response(null, { status: 404 });
  return Response.json(await listTracks(getDb(), id), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
