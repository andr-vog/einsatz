import { ValidationError } from "@/server/validation";
import { prepareOverlayImage } from "./image-storage";
import type { UploadKind } from "./image-upload";

/**
 * Bereitet ein Bild-Overlay in einem eigenen Prozess auf (siehe
 * isolated-image.ts): liest die Quelle von stdin, schreibt Breite und Höhe
 * (je 4 Byte) und das WebP nach stdout. Eine abgelehnte Datei endet mit
 * Code 2 und der Meldung auf stderr.
 */
async function main() {
  const kind = process.argv[2] as UploadKind;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  try {
    const { webp, width, height } = await prepareOverlayImage(
      kind,
      Buffer.concat(chunks),
    );
    const size = Buffer.alloc(8);
    size.writeUInt32BE(width, 0);
    size.writeUInt32BE(height, 4);
    process.stdout.write(Buffer.concat([size, webp]));
  } catch (error) {
    if (error instanceof ValidationError) {
      process.stderr.write(error.message);
      process.exitCode = 2;
      return;
    }
    throw error;
  }
}

void main();
