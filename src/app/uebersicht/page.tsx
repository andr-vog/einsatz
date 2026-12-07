import { Container } from "@mantine/core";
import { adminNotices } from "@/server/auth/admin-notices";
import { requireUser } from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import {
  createSingleIncidentAction,
  locateSiteAction,
  prepareFrameOperationAction,
} from "../rahmeneinsaetze/actions";
import { listRunningFrameOperations } from "../running-frame-operations";
import { StartPage } from "../StartPage";

/**
 * Die Übersicht: Einsatz anlegen, Dienst vorbereiten, Rahmeneinsätze und
 * was gerade läuft oder vorbereitet ist (Führungsassistenz nur das ihrer Einteilung).
 * Gestartet wird auf der Lagekarte (`/`); von dort geht es hierher.
 */
export default async function Uebersicht() {
  const user = await requireUser();
  const db = getDb();
  const running = await listRunningFrameOperations(db, user);
  const notices = await adminNotices(db, user);

  return (
    <Container py="lg">
      <StartPage
        canLead={hasRight(user.role, "einsätze-führen")}
        isAdmin={user.role === "admin"}
        myService={
          user.role === "helfer"
            ? "instead"
            : user.role === "admin" || user.role === "fuehrung"
              ? "also"
              : undefined
        }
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
