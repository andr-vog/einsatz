"use server";

import type { ActionResult } from "@/app/action-result";
import type { MapView } from "@/map/view";
import { setDefaultView } from "@/server/frame-operations/frame-operations";
import { frameOperationAction } from "./frame-operation-action";

export async function setDefaultViewAction(
  frameOperationId: string,
  view: MapView,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await setDefaultView(db, frameOperationId, view);
      return frameOperationId;
    },
  );
}
