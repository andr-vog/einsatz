"use server";

import type { ActionResult } from "@/app/action-result";
import { assignMember, unassignMember } from "@/server/auth/operation-members";
import { operationAction } from "./operation-action";

export async function assignMemberAction(
  operationId: string,
  userId: string,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-führen", operation: operationId },
    async (db, user) => {
      await assignMember(db, operationId, userId, user.username);
      return operationId;
    },
  );
}

export async function unassignMemberAction(
  operationId: string,
  userId: string,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-führen", operation: operationId },
    async (db, user) => {
      await unassignMember(db, operationId, userId, user.username);
      return operationId;
    },
  );
}
