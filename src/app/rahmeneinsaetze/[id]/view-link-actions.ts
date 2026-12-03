"use server";

import type { ActionResult } from "@/app/action-result";
import type { CreateViewLinkResult } from "@/map/ViewLinkPanel";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  type CreatedViewLink,
  createViewLink,
  revokeViewLink,
} from "@/server/viewlinks/view-links";
import {
  changeFrameOperation,
  frameOperationAction,
} from "./frame-operation-action";

/**
 * Erzeugt einen Ansichtslink; nur die Antwort trägt sein Token, damit ihn
 * die Führung gleich weitergeben kann.
 */
export async function createViewLinkAction(
  frameOperationId: string,
  label: string,
  validHours: number,
): Promise<CreateViewLinkResult> {
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationId,
  );
  let created: CreatedViewLink | undefined;
  const { error } = await changeFrameOperation(async () => {
    created = await createViewLink(getDb(), {
      frameOperationId,
      label,
      validHours,
      actor: user.username,
    });
    return frameOperationId;
  });
  if (error !== undefined || !created) return { error };
  return { id: created.id, token: created.token };
}

export async function revokeViewLinkAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await revokeViewLink(db, frameOperationId, id, user.username);
      return frameOperationId;
    },
  );
}
