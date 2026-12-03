import { defaultImagePlacement } from "@/map/image-overlay";
import type { ViewExtent } from "@/map/view";
import type { Queryable } from "@/server/db/db";
import { requireFrameOperation } from "@/server/frame-operations/frame-operations";
import {
  assertUuid,
  isValidLatLng,
  trimmedName,
  ValidationError,
} from "@/server/validation";
import {
  createImageOverlay,
  getImageOverlay,
  IMAGE_OVERLAY_NOT_FOUND,
  replaceImageOverlayFile,
} from "./image-overlays";
import { deleteOverlayFiles, storeOverlayImage } from "./image-storage";
import {
  assertUploadContent,
  classifyUpload,
  enforceUploadSize,
} from "./image-upload";
import { prepareOverlayImageIsolated } from "./isolated-image";

/**
 * Bindet eine PDF-/PNG-Datei als Bild-Overlay ein, mittig im Kartenausschnitt
 * `view` des Hochladenden.
 */
export async function addImageOverlay(
  db: Queryable,
  input: { frameOperationId: string; file: File; view: unknown },
): Promise<void> {
  const { frameOperationId, file, view } = input;
  assertUuid(frameOperationId);
  assertViewExtent(view);
  const name = trimmedName(file.name, "Der Dateiname");
  const { webp, width, height } = await prepareUpload(file);
  // Vor dem Schreiben ins Volume abbrechen – keine verwaiste Datei/Zeile.
  await requireFrameOperation(db, frameOperationId);
  const filePath = await storeOverlayImage(frameOperationId, webp);
  try {
    await createImageOverlay(db, {
      frameOperationId,
      filePath,
      name,
      widthPx: width,
      heightPx: height,
      placement: defaultImagePlacement(view, width / height),
    });
  } catch (err) {
    await deleteOverlayFiles([filePath]); // keine verwaisten Dateien im Volume
    throw err;
  }
}

/**
 * Ersetzt die Datei eines Bild-Overlays des Rahmeneinsatzes `frameOperationId`; die
 * Platzierung bleibt.
 */
export async function replaceImageOverlayImage(
  db: Queryable,
  input: { frameOperationId: string; overlayId: string; file: File },
): Promise<void> {
  const { frameOperationId, overlayId, file } = input;
  assertUuid(frameOperationId);
  assertUuid(overlayId);
  const name = trimmedName(file.name, "Der Dateiname");
  const existing = await getImageOverlay(db, overlayId);
  if (existing?.frameOperationId !== frameOperationId) {
    // Vor dem Aufbereiten abbrechen – keine Datei in einem fremden Rahmeneinsatz.
    throw new ValidationError(IMAGE_OVERLAY_NOT_FOUND);
  }
  const { webp, width, height } = await prepareUpload(file);
  const filePath = await storeOverlayImage(frameOperationId, webp);
  try {
    await replaceImageOverlayFile(db, frameOperationId, overlayId, {
      filePath,
      name,
      widthPx: width,
      heightPx: height,
    });
  } catch (err) {
    await deleteOverlayFiles([filePath]); // keine verwaiste neue Datei
    throw err;
  }
  await deleteOverlayFiles([existing.filePath]); // alte Version entfernen
}

function assertViewExtent(view: unknown): asserts view is ViewExtent {
  const extent = view as Partial<ViewExtent> | null;
  const valid =
    typeof view === "object" &&
    extent !== null &&
    isValidLatLng(extent.lat, extent.lng) &&
    isPositiveLength(extent.widthM) &&
    isPositiveLength(extent.heightM);
  if (!valid) throw new ValidationError("Der Kartenausschnitt ist ungültig.");
}

const isPositiveLength = (m: unknown): boolean =>
  typeof m === "number" && Number.isFinite(m) && m > 0;

/** Prüft eine hochgeladene PDF-/PNG-Datei und bereitet sie als WebP auf. */
async function prepareUpload(file: File) {
  const buffer = Buffer.from(await file.arrayBuffer());
  enforceUploadSize(buffer.byteLength);
  const kind = classifyUpload(file.type, file.name);
  assertUploadContent(kind, buffer);
  return prepareOverlayImageIsolated(kind, buffer);
}
