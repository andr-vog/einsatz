import { Container } from "@mantine/core";
import { requireUser } from "@/server/auth/current-user";
import { listFrameOperationIdsOfMember } from "@/server/auth/frame-operation-members";
import { hasRight, seesAllFrameOperations } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { traccarProblem } from "@/server/traccar/traccar";
import { logoutAction } from "../account/actions";
import { createFrameOperationAction } from "./actions";
import {
  type FrameOperationSummary,
  FrameOperationsOverview,
} from "./FrameOperationsOverview";
import {
  closeFrameOperationAction,
  reopenFrameOperationAction,
} from "./lifecycle-actions";

export default async function FrameOperationsPage() {
  const user = await requireUser();
  const db = getDb();
  const all = await listFrameOperations(db);
  // Mitarbeit sieht nur die Rahmeneinsätze, denen sie zugewiesen ist.
  const assigned = seesAllFrameOperations(user.role)
    ? null
    : new Set(await listFrameOperationIdsOfMember(db, user.id));
  const frameOperations = assigned
    ? all.filter((o) => assigned.has(o.id))
    : all;
  const summaries: FrameOperationSummary[] = frameOperations.map(
    (frameOperation) => ({
      id: frameOperation.id,
      name: frameOperation.name,
      description: frameOperation.description,
      status: frameOperation.status,
    }),
  );

  return (
    <Container py="lg">
      <FrameOperationsOverview
        frameOperations={summaries}
        createAction={createFrameOperationAction}
        onCloseFrameOperation={closeFrameOperationAction}
        onReopenFrameOperation={reopenFrameOperationAction}
        onLogout={logoutAction}
        isAdmin={user.role === "admin"}
        canLead={hasRight(user.role, "einsätze-führen")}
        traccarProblem={user.role === "admin" ? traccarProblem() : null}
      />
    </Container>
  );
}
