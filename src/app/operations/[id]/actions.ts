"use server";

import type { ActionResult } from "@/app/action-result";
import type { MapView } from "@/map/view";
import { setDeviceLinksEnabled } from "@/server/operations/device-links";
import { setDefaultView } from "@/server/operations/operations";
import { operationAction } from "./operation-action";

export async function setDefaultViewAction(
  operationId: string,
  view: MapView,
): Promise<ActionResult> {
  return operationAction(async (db) => {
    await setDefaultView(db, operationId, view);
    return operationId;
  });
}

export async function setDeviceLinksEnabledAction(
  operationId: string,
  enabled: boolean,
): Promise<ActionResult> {
  return operationAction(async (db, user) => {
    await setDeviceLinksEnabled(db, operationId, enabled, user.username);
    return operationId;
  });
}
