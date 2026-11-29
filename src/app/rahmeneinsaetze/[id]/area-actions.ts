"use server";

import type { ActionResult } from "@/app/action-result";
import type { AreaGeometry, AreaStyle } from "@/map/area";
import {
  createArea,
  deleteArea,
  updateAreaGeometry,
  updateAreaStyle,
} from "@/server/areas/areas";
import { frameOperationAction } from "./frame-operation-action";

const DEFAULT_AREA_STYLE: AreaStyle = {
  color: "#e2001a",
  opacity: 0.4,
  label: "",
};

export async function createAreaAction(
  frameOperationId: string,
  geometry: AreaGeometry,
): Promise<ActionResult & { id?: string }> {
  let id: string | undefined;
  const result = await frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      ({ id } = await createArea(db, {
        frameOperationId,
        geometry,
        ...DEFAULT_AREA_STYLE,
      }));
      return frameOperationId;
    },
  );
  return { ...result, id };
}

export async function updateAreaStyleAction(
  frameOperationId: string,
  id: string,
  style: AreaStyle,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await updateAreaStyle(db, frameOperationId, id, style);
      return frameOperationId;
    },
  );
}

export async function updateAreaGeometryAction(
  frameOperationId: string,
  id: string,
  geometry: AreaGeometry,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await updateAreaGeometry(db, frameOperationId, id, geometry);
      return frameOperationId;
    },
  );
}

export async function deleteAreaAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await deleteArea(db, frameOperationId, id);
      return frameOperationId;
    },
  );
}
