import { Container } from "@mantine/core";
import { adminNotices } from "@/server/auth/admin-notices";
import { requireUser } from "@/server/auth/current-user";
import { listFrameOperationIdsOfMember } from "@/server/auth/frame-operation-members";
import { hasRight, seesAllFrameOperations } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import {
  createSingleIncidentAction,
  locateSiteAction,
  prepareFrameOperationAction,
} from "./rahmeneinsaetze/actions";
import { StartPage } from "./StartPage";

/**
 * Die Startseite: Einsatz anlegen, Dienst vorbereiten, Rahmeneinsätze und
 * was gerade läuft oder vorbereitet ist (Mitarbeit nur Zugewiesenes).
 */
export default async function Home() {
  const user = await requireUser();
  const db = getDb();
  const assigned = seesAllFrameOperations(user.role)
    ? null
    : new Set(await listFrameOperationIdsOfMember(db, user.id));
  const running = (await listFrameOperations(db))
    .filter((o) => o.status !== "closed")
    .filter((o) => !assigned || assigned.has(o.id))
    .map((o) => ({
      id: o.id,
      name: o.name,
      status: o.status,
      kind: o.kind,
      plannedStart: o.plannedStart?.toISOString() ?? null,
    }));
  const notices = await adminNotices(db, user);

  return (
    <Container py="lg">
      <StartPage
        canLead={hasRight(user.role, "einsätze-führen")}
        running={running}
        createSingleAction={createSingleIncidentAction}
        locateSite={locateSiteAction}
        prepareAction={prepareFrameOperationAction}
        adminNotices={
          notices && {
            locked: notices.locked.map((a) => ({
              username: a.username,
              lockedUntil: a.lockedUntil.toISOString(),
            })),
            ownPasskeyMissing: notices.ownPasskeyMissing,
            setupLinksUsed: notices.setupLinksUsed.map((l) => ({
              username: l.username,
              usedAt: l.usedAt.toISOString(),
            })),
          }
        }
      />
    </Container>
  );
}
