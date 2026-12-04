import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { replaceImageOverlayImage } from "@/server/image-overlays/image-overlay-uploads";
import {
  getImageOverlay,
  IMAGE_OVERLAY_NOT_FOUND,
} from "@/server/image-overlays/image-overlays";
import { overlayImageResponse } from "@/server/image-overlays/overlay-response";
import {
  formFile,
  handleUpload,
  IMAGE_UPLOAD_MESSAGES,
} from "../../upload-route";

/** Liefert das gerenderte Bild eines Bild-Overlays aus dem Docker-Volume. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; overlayId: string }> },
) {
  const { id, overlayId } = await params;
  await requireFrameOperationRight("einsätze-mitarbeiten", id);
  return overlayImageResponse(getDb(), overlayId, id);
}

/**
 * Ersetzt die Datei eines Bild-Overlays des Rahmeneinsatzes `id`: `file`. Ein
 * Overlay, das es in diesem Rahmeneinsatz nicht gibt, weist die Route ab,
 * bevor sie den Upload liest.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; overlayId: string }> },
) {
  const { id, overlayId } = await params;
  return handleUpload(
    request,
    id,
    IMAGE_UPLOAD_MESSAGES,
    async (db, form) => {
      await replaceImageOverlayImage(db, {
        frameOperationId: id,
        overlayId,
        file: formFile(form),
      });
      return id;
    },
    async (db) => {
      if (!isUuid(id) || !isUuid(overlayId)) {
        return { error: "Ungültige ID.", status: 400 };
      }
      const overlay = await getImageOverlay(db, overlayId);
      return overlay?.frameOperationId === id
        ? null
        : { error: IMAGE_OVERLAY_NOT_FOUND, status: 404 };
    },
  );
}
