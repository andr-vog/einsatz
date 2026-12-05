import { requireUser } from "@/server/auth/current-user";
import { parseTile, tileProxy } from "@/server/tiles/tile-proxy";

/** Kartenkachel für angemeldete Nutzer; Budget je Konto. */
export async function GET(
  _request: Request,
  {
    params,
  }: { params: Promise<{ source: string; z: string; x: string; y: string }> },
) {
  const user = await requireUser();
  const { source, z, x, y } = await params;
  const tile = parseTile(source, z, x, y);
  if (!tile) return new Response(null, { status: 404 });
  return tileProxy.respond(tile, `user:${user.id}`);
}
