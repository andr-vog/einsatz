"use server";

import type { ActionResult } from "@/app/action-result";
import type { ImagePlacement } from "@/map/image-overlay";
import {
  deleteImageOverlay,
  setImageOverlayVisibility,
  updateImagePlacement,
} from "@/server/image-overlays/image-overlays";
import { deleteOverlayFiles } from "@/server/image-overlays/image-storage";
import { frameOperationAction } from "./frame-operation-action";

const DELETE_FAILED = "Das Bild-Overlay konnte nicht gelöscht werden.";

export async function updateImageOverlayPlacementAction(
  frameOperationId: string,
  id: string,
  placement: ImagePlacement,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await updateImagePlacement(db, frameOperationId, id, placement);
      return frameOperationId;
    },
  );
}

export async function setImageOverlayVisibilityAction(
  frameOperationId: string,
  id: string,
  visible: boolean,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await setImageOverlayVisibility(db, frameOperationId, id, visible);
      return frameOperationId;
    },
  );
}

// Ist die Zeile gelöscht, ist die Löschung vollzogen: Ein Fehler beim
// Aufräumen der Datei (verwaiste Datei im Volume) ist Server-Hygiene, kein
// Nutzerfehler. Er darf `run` nicht verlassen, sonst würde nicht revalidiert
// und das gelöschte Overlay bei allen Clients weiter gerendert.
export async function deleteImageOverlayAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      const { filePath } = await deleteImageOverlay(db, frameOperationId, id);
      await cleanUpOverlayFile(filePath);
      return frameOperationId;
    },
    DELETE_FAILED,
  );
}

async function cleanUpOverlayFile(filePath: string): Promise<void> {
  try {
    await deleteOverlayFiles([filePath]);
  } catch (err) {
    // Pfad mitloggen, damit die verwaiste Datei im Volume auffindbar bleibt.
    console.error(
      `Overlay-Datei konnte nicht aufgeräumt werden (${filePath}):`,
      err,
    );
  }
}
