"use server";

import type { ActionResult } from "@/app/action-result";
import { createViewLink, deleteViewLink } from "@/server/viewlinks/view-links";
import { frameOperationAction } from "./frame-operation-action";

export async function createViewLinkAction(
  frameOperationId: string,
  label: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db) => {
      await createViewLink(db, { frameOperationId, label });
      return frameOperationId;
    },
  );
}

export async function deleteViewLinkAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db) => {
      await deleteViewLink(db, frameOperationId, id);
      return frameOperationId;
    },
  );
}
