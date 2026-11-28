import { Container } from "@mantine/core";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listOperations } from "@/server/operations/operations";
import { traccarConfigProblem } from "@/server/traccar/traccar";
import { logoutAction } from "../account/actions";
import { createOperationAction } from "./actions";
import {
  closeOperationAction,
  deleteOperationAction,
  reopenOperationAction,
} from "./lifecycle-actions";
import {
  type OperationSummary,
  OperationsOverview,
} from "./OperationsOverview";

export default async function OperationsPage() {
  const user = await requireUser();
  const operations = await listOperations(getDb());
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
        onDeleteOperation={deleteOperationAction}
        onLogout={logoutAction}
        isAdmin={user.role === "admin"}
        traccarProblem={user.role === "admin" ? traccarConfigProblem() : null}
      />
    </Container>
  );
}
