import { NextResponse } from "next/server";
import { currentSessionToken } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { noStore } from "@/server/http/no-store";
import { overlayImageResponse } from "@/server/image-overlays/overlay-response";
import { frameOperationForMobileSession } from "@/server/mobile/mobile-view";

/** Das Bild eines sichtbaren Bild-Overlays für die Mobilansicht. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; overlayId: string }> },
) {
  const { id, overlayId } = await params;
  const db = getDb();
  const access = await frameOperationForMobileSession(
    db,
    await currentSessionToken(),
    id,
  );
  if (!access) return noStore(new NextResponse("Kein Zugang", { status: 403 }));
  return noStore(
    await overlayImageResponse(db, overlayId, access.id, { visibleOnly: true }),
  );
}
