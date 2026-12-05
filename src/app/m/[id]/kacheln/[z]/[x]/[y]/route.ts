import { currentSessionToken } from "@/server/auth/current-user";
import { hashSessionToken } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { noStore } from "@/server/http/no-store";
import { frameOperationForMobileSession } from "@/server/mobile/mobile-view";
import { parseTile, tileProxy } from "@/server/tiles/tile-proxy";

/** Kartenkachel für die Mobilansicht; Budget je Sitzung, nichts bleibt im Browser-Cache. */
export async function GET(
  _request: Request,
  {
    params,
  }: { params: Promise<{ id: string; z: string; x: string; y: string }> },
) {
  const { id, z, x, y } = await params;
  const token = await currentSessionToken();
  if (!token || !(await frameOperationForMobileSession(getDb(), token, id))) {
    return noStore(new Response("Kein Zugang", { status: 403 }));
  }
  const tile = parseTile(z, x, y);
  if (!tile) return noStore(new Response(null, { status: 404 }));
  return noStore(
    await tileProxy.respond(tile, `mobile:${hashSessionToken(token)}`),
  );
}
