import { createHash } from "node:crypto";
import { getDb } from "@/server/db/pg";
import { parseTile, tileProxy } from "@/server/tiles/tile-proxy";
import { resolveViewAccess } from "@/server/viewlinks/view-links";

/** Kartenkachel für die Ansichtslink-Ansicht; token-gebunden, Budget je Ansichtslink. */
export async function GET(
  _request: Request,
  {
    params,
  }: { params: Promise<{ token: string; z: string; x: string; y: string }> },
) {
  const { token, z, x, y } = await params;
  const access = await resolveViewAccess(getDb(), token);
  if (!access) return new Response("Kein Zugang", { status: 403 });
  const tile = parseTile(z, x, y);
  if (!tile) return new Response(null, { status: 404 });
  return tileProxy.respond(
    tile,
    `view:${createHash("sha256").update(token).digest("hex")}`,
  );
}
