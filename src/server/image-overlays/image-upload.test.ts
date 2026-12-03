import { describe, expect, it } from "vitest";
import { ValidationError } from "@/server/validation";
import {
  assertUploadContent,
  CONTENT_MISMATCH,
  classifyUpload,
  enforceUploadSize,
  MAX_UPLOAD_BYTES,
} from "./image-upload";

describe("enforceUploadSize", () => {
  it("accepts a file within the 20 MB cap", () => {
    expect(() => enforceUploadSize(MAX_UPLOAD_BYTES)).not.toThrow();
  });

  it("rejects a file over the cap", () => {
    expect(() => enforceUploadSize(MAX_UPLOAD_BYTES + 1)).toThrow(
      ValidationError,
    );
  });
});

describe("classifyUpload", () => {
  it("accepts PNG and PDF by content-type", () => {
    expect(classifyUpload("image/png", "x")).toBe("png");
    expect(classifyUpload("application/pdf", "x")).toBe("pdf");
  });

  it("falls back to the filename extension", () => {
    expect(classifyUpload("application/octet-stream", "plan.PNG")).toBe("png");
    expect(classifyUpload("application/octet-stream", "plan.pdf")).toBe("pdf");
  });

  it("rejects other formats", () => {
    expect(() => classifyUpload("image/jpeg", "plan.jpg")).toThrow(
      ValidationError,
    );
  });
});

describe("assertUploadContent", () => {
  const PNG_SIGNATURE = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  it("accepts a PNG by its signature and a PDF by its header", () => {
    expect(() =>
      assertUploadContent(
        "png",
        Buffer.concat([PNG_SIGNATURE, Buffer.alloc(8)]),
      ),
    ).not.toThrow();
    expect(() =>
      assertUploadContent("pdf", Buffer.from("%PDF-1.7\n...")),
    ).not.toThrow();
  });

  it("accepts a PDF header after some leading bytes, as PDF readers do", () => {
    const pdf = Buffer.concat([
      Buffer.alloc(100, 0x20),
      Buffer.from("%PDF-1.4"),
    ]);
    expect(() => assertUploadContent("pdf", pdf)).not.toThrow();
  });

  it.each([
    ["a JPEG named .png", "png", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])],
    ["a text file named .png", "png", Buffer.from("not an image at all")],
    ["a PNG named .pdf", "pdf", PNG_SIGNATURE],
    [
      "a PDF header after 1 KB",
      "pdf",
      Buffer.concat([Buffer.alloc(1100), Buffer.from("%PDF-1.4")]),
    ],
    ["an empty file", "png", Buffer.alloc(0)],
  ] as const)("refuses %s", (_, kind, buffer) => {
    expect(() => assertUploadContent(kind, buffer)).toThrow(
      new ValidationError(CONTENT_MISMATCH),
    );
  });
});
