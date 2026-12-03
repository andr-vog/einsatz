"use server";

import type { ActionResult } from "@/app/action-result";
import { requireFrameOperation } from "@/server/frame-operations/frame-operations";
import { loadKmlFromUrl } from "@/server/kml/kml-import";
import {
  createKmlOverlay,
  deleteKmlOverlay,
  reloadKmlOverlay,
  setKmlVisibility,
} from "@/server/kml/kml-overlays";
import { assertText, ValidationError } from "@/server/validation";
import { frameOperationAction } from "./frame-operation-action";
import { KML_LOAD_FAILED } from "./upload-messages";

const MAX_KML_URL_LENGTH = 2000;

export async function addKmlUrlAction(
  frameOperationId: string,
  name: string,
  url: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      assertText(url, "Die KML-URL", MAX_KML_URL_LENGTH);
      const source = url.trim();
      if (!source) throw new ValidationError("Bitte eine KML-URL angeben.");
      await requireFrameOperation(db, frameOperationId);
      const content = await loadKmlFromUrl(source, user.id);
      await createKmlOverlay(db, {
        frameOperationId,
        sourceType: "url",
        sourceUrl: source,
        name,
        content,
      });
      return frameOperationId;
    },
    KML_LOAD_FAILED,
  );
}

export async function setKmlVisibilityAction(
  frameOperationId: string,
  id: string,
  visible: boolean,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await setKmlVisibility(db, frameOperationId, id, visible);
      return frameOperationId;
    },
  );
}

export async function reloadKmlAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      await reloadKmlOverlay(db, frameOperationId, id, (url) =>
        loadKmlFromUrl(url, user.id),
      );
      return frameOperationId;
    },
    KML_LOAD_FAILED,
  );
}

export async function removeKmlAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await deleteKmlOverlay(db, frameOperationId, id);
      return frameOperationId;
    },
  );
}
