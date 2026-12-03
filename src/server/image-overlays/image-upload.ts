import { ValidationError } from "@/server/validation";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
export const UPLOAD_TOO_LARGE = "Die Datei ist größer als 20 MB.";

/** Deckelt Uploads bei 20 MB pro Datei. */
export function enforceUploadSize(bytes: number): void {
  if (bytes > MAX_UPLOAD_BYTES) {
    throw new ValidationError(UPLOAD_TOO_LARGE);
  }
}

export type UploadKind = "png" | "pdf";

/** Lässt nur PDF und PNG zu (per Content-Type oder Dateiendung); alles andere wird abgelehnt. */
export function classifyUpload(
  contentType: string,
  filename: string,
): UploadKind {
  const ct = contentType.toLowerCase();
  const name = filename.toLowerCase();
  if (ct === "image/png" || name.endsWith(".png")) return "png";
  if (ct === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  throw new ValidationError("Nur PDF- oder PNG-Dateien werden unterstützt.");
}

export const CONTENT_MISMATCH = "Der Inhalt der Datei ist kein PDF oder PNG.";

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** PDF-Leser suchen den Kopf `%PDF-` in den ersten 1024 Byte. */
const PDF_HEADER_WINDOW = 1024;

/**
 * Prüft, ob der Inhalt zur angegebenen Art passt: PNG an seiner Signatur,
 * PDF an seinem Kopf. So bekommt die Bildbibliothek nur PNG zu sehen, nicht
 * jedes Format, das sie sonst noch dekodieren könnte.
 */
export function assertUploadContent(kind: UploadKind, buffer: Buffer): void {
  const matches =
    kind === "png"
      ? buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
      : buffer.subarray(0, PDF_HEADER_WINDOW).includes("%PDF-");
  if (!matches) throw new ValidationError(CONTENT_MISMATCH);
}
