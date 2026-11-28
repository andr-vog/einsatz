import { Container } from "@mantine/core";
import { requireUser } from "@/server/auth/current-user";
import { listOperationIdsOfMember } from "@/server/auth/operation-members";
import { hasRight, seesAllOperations } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { listOperations } from "@/server/operations/operations";
import { traccarProblem } from "@/server/traccar/traccar";
import { logoutAction } from "../account/actions";
import { createOperationAction } from "./actions";
import {
  closeOperationAction,
  reopenOperationAction,
} from "./lifecycle-actions";
import {
  type OperationSummary,
  OperationsOverview,
} from "./OperationsOverview";

export default async function OperationsPage() {
  const user = await requireUser();
  const db = getDb();
  const all = await listOperations(db);
  // Mitarbeit sieht nur die Einsätze, denen sie zugewiesen ist.
  const assigned = seesAllOperations(user.role)
    ? null
    : new Set(await listOperationIdsOfMember(db, user.id));
  const operations = assigned ? all.filter((o) => assigned.has(o.id)) : all;
  const summaries: OperationSummary[] = operations.map((operation) => ({
    id: operation.id,
    name: operation.name,
    description: operation.description,
    status: operation.status,
  }));

  return (
    <Container py="lg">
      <OperationsOverview
        operations={summaries}
        createAction={createOperationAction}
        onCloseOperation={closeOperationAction}
        onReopenOperation={reopenOperationAction}
        onLogout={logoutAction}
        isAdmin={user.role === "admin"}
        canLead={hasRight(user.role, "einsätze-führen")}
        traccarProblem={user.role === "admin" ? traccarProblem() : null}
      />
    </Container>
  );
}
