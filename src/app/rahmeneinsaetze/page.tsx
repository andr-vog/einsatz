import { Container } from "@mantine/core";
import { incidentLabel } from "@/incidents/incident";
import { archiveMailPreset } from "@/server/archive/archive-mail";
import { getArchiveInfo } from "@/server/archive/archives";
import { requireUser } from "@/server/auth/current-user";
import { hasRight, visibleFrameOperationIds } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { recentlyLost } from "@/server/events/frame-operation-presence";
import { listStartConflicts } from "@/server/frame-operations/frame-operation-lifecycle";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { listIncidents } from "@/server/incidents/incidents";
import { mailAvailable, mailProblem } from "@/server/mail/smtp-config";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import { traccarProblem } from "@/server/traccar/traccar";
import { what3wordsProblem } from "@/server/what3words/what3words-service";
import { logoutAction } from "../account/actions";
import {
  createFrameOperationAction,
  createSingleIncidentAction,
  locateSiteAction,
  prepareFrameOperationAction,
} from "./actions";
import {
  type FrameOperationSummary,
  FrameOperationsOverview,
} from "./FrameOperationsOverview";
import {
  closeFrameOperationAction,
  createArchiveAction,
  markNotConductedAction,
  openPreparedFrameOperationAction,
  sendArchiveMailAction,
} from "./lifecycle-actions";

export default async function FrameOperationsPage() {
  const user = await requireUser();
  const db = getDb();
  const all = await listFrameOperations(db);
  // Die Führung aus der Einteilung sieht nur ihre Rahmeneinsätze.
  const assigned = await visibleFrameOperationIds(db, user);
  const frameOperations = assigned
    ? all.filter((o) => assigned.has(o.id))
    : all;
  const canLead = hasRight(user.role, "einsätze-führen");
  const summaries: FrameOperationSummary[] = await Promise.all(
    frameOperations.map(async (frameOperation) => {
      const archive =
        frameOperation.status === "closed"
          ? await getArchiveInfo(db, frameOperation.id)
          : null;
      return {
        id: frameOperation.id,
        number: frameOperation.number,
        name: frameOperation.name,
        description: frameOperation.description,
        status: frameOperation.status,
        kind: frameOperation.kind,
        exercise: frameOperation.exercise,
        plannedStart: frameOperation.plannedStart?.toISOString() ?? null,
        notConducted: frameOperation.notConducted,
        hasArchive: archive !== null,
        archiveOutdated: archive?.outdated ?? false,
        // Der Abschluss nennt die offenen Einsätze, die er mit abschließt.
        openIncidents:
          canLead && frameOperation.status === "active"
            ? (await listIncidents(db, frameOperation.id))
                .filter((i) => i.status === "open")
                .map((i) => `${incidentLabel(i.number)} ${i.title}`)
            : [],
        // Der Abschluss nennt, wo offline geschriebene Einträge warten könnten.
        lostConnections:
          canLead && frameOperation.status === "active"
            ? recentlyLost(frameOperation.id).map((l) => ({
                name: l.name,
                lostAt: l.lostAt.toISOString(),
              }))
            : [],
        // „Dienst eröffnen“ fragt nach, was noch anderswo läuft.
        startConflicts:
          canLead && frameOperation.status === "planned"
            ? await listStartConflicts(db, frameOperation.id)
            : [],
      };
    }),
  );

  return (
    <Container py="lg">
      <FrameOperationsOverview
        frameOperations={summaries}
        createAction={createFrameOperationAction}
        prepareAction={prepareFrameOperationAction}
        createSingleAction={createSingleIncidentAction}
        locateSite={locateSiteAction}
        onCloseFrameOperation={closeFrameOperationAction}
        onCreateArchive={createArchiveAction}
        onOpenService={openPreparedFrameOperationAction}
        onMarkNotConducted={markNotConductedAction}
        onLogout={logoutAction}
        isAdmin={user.role === "admin"}
        canLead={canLead}
        patientDisclosure={canLead && patientRecordsEnabled()}
        traccarProblem={user.role === "admin" ? traccarProblem() : null}
        what3wordsProblem={user.role === "admin" ? what3wordsProblem() : null}
        mailProblem={user.role === "admin" ? mailProblem() : null}
        archiveMail={
          canLead && mailAvailable()
            ? {
                preset: await archiveMailPreset(db),
                onSend: sendArchiveMailAction,
              }
            : null
        }
      />
    </Container>
  );
}
