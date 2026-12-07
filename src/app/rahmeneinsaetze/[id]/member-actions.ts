"use server";

import type { ActionResult } from "@/app/action-result";
import {
  assignMember,
  unassignMember,
} from "@/server/auth/frame-operation-members";
import { actorName } from "@/server/auth/users";
import { frameOperationAction } from "./frame-operation-action";

export async function assignMemberAction(
  frameOperationId: string,
  userId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await assignMember(db, frameOperationId, userId, actorName(user));
      return frameOperationId;
    },
  );
}

/** Entzieht eine Zuweisung; auch nach dem Abschluss, damit der Zugang endet. */
export async function unassignMemberAction(
  frameOperationId: string,
  userId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationId,
      whenClosed: true,
    },
    async (db, user) => {
      await unassignMember(db, frameOperationId, userId, actorName(user));
      return frameOperationId;
    },
  );
}
