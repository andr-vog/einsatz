import type { RunningFrameOperation } from "@/app/StartPage";
import { listFrameOperationIdsOfMember } from "@/server/auth/frame-operation-members";
import { seesAllFrameOperations } from "@/server/auth/permissions";
import type { AuthenticatedUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { listFrameOperations } from "@/server/frame-operations/frame-operations";

/**
 * Was gerade läuft oder vorbereitet ist, für Startseite und Übersicht:
 * Mitarbeit sieht nur die Rahmeneinsätze, denen sie zugewiesen ist.
 */
export async function listRunningFrameOperations(
  db: Db,
  user: Pick<AuthenticatedUser, "id" | "role">,
): Promise<RunningFrameOperation[]> {
  const assigned = seesAllFrameOperations(user.role)
    ? null
    : new Set(await listFrameOperationIdsOfMember(db, user.id));
  return (await listFrameOperations(db))
    .filter((o) => o.status !== "closed")
    .filter((o) => !assigned || assigned.has(o.id))
    .map((o) => ({
      id: o.id,
      name: o.name,
      status: o.status,
      kind: o.kind,
      exercise: o.exercise,
      plannedStart: o.plannedStart?.toISOString() ?? null,
    }));
}
