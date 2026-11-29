import { loadReadOnlySituationMap } from "@/app/read-only-situation-map";
import { LinkClosed } from "@/map/LinkClosed";
import { ViewLinkView } from "@/map/ViewLinkView";
import { getDb } from "@/server/db/pg";
import { resolveViewAccess } from "@/server/viewlinks/view-links";

export default async function ViewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const db = getDb();
  const access = await resolveViewAccess(db, token);
  if (!access) return <LinkClosed />;
  const map = await loadReadOnlySituationMap(
    db,
    access.frameOperationId,
    "/view",
    token,
  );
  if (!map) return <LinkClosed />;
  return <ViewLinkView {...map} />;
}
