"use server";

import type { ActionResult } from "@/app/action-result";
import {
  assignMember,
  unassignMember,
} from "@/server/auth/frame-operation-members";
import { frameOperationAction } from "./frame-operation-action";

export async function assignMemberAction(
  frameOperationId: string,
  userId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await assignMember(db, frameOperationId, userId, user.username);
      return frameOperationId;
    },
  );
}

export async function unassignMemberAction(
  frameOperationId: string,
  userId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await unassignMember(db, frameOperationId, userId, user.username);
      return frameOperationId;
    },
  );
}
