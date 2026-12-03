import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/validation";
import { minimalPdf } from "@/test/minimal-pdf";
import {
  PREPARE_TOO_SLOW,
  prepareOverlayImageIsolated,
} from "./isolated-image";

const png = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: "#c00" },
  })
    .png()
    .toBuffer();

const isWebp = (buffer: Buffer) =>
  buffer.toString("ascii", 0, 4) === "RIFF" &&
  buffer.toString("ascii", 8, 12) === "WEBP";

describe("prepareOverlayImageIsolated", { timeout: 60_000 }, () => {
  it("prepares a PNG in its own process", async () => {
    const result = await prepareOverlayImageIsolated(
      "png",
      await png(5000, 10),
    );
    expect(isWebp(result.webp)).toBe(true);
    expect(result).toMatchObject({ width: 3000, height: 6 });
  });

  it("prepares a PDF from its first page", async () => {
    const result = await prepareOverlayImageIsolated(
      "pdf",
      minimalPdf(600, 300),
    );
    expect(result).toMatchObject({ width: 1800, height: 900 });
  });

  it("passes on the refusal of an unreadable file", async () => {
    await expect(
      prepareOverlayImageIsolated("png", Buffer.alloc(24)),
    ).rejects.toThrow(
      new ValidationError("Das Bild konnte nicht verarbeitet werden."),
    );
  });

  it("stops a file that takes too long, and the next one still runs", async () => {
    const slow = prepareOverlayImageIsolated("png", await png(10, 10), 1);
    const next = prepareOverlayImageIsolated("png", await png(10, 10));
    await expect(slow).rejects.toThrow(new ValidationError(PREPARE_TOO_SLOW));
    expect(await next).toMatchObject({ width: 10, height: 10 });
  });
});
