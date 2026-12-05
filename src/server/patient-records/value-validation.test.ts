import { describe, expect, it } from "vitest";
import type {
  TemplateItem,
  TemplateSnapshot,
} from "@/patient-records/template";
import { ValidationError } from "@/server/validation";
import {
  normalizeRecordValue,
  SIGNATURE_MAX_HEIGHT,
  SIGNATURE_MAX_WIDTH,
} from "./value-validation";

const SNAPSHOT: TemplateSnapshot = {
  organization: "DRK",
  texts: {},
  statistics: { einsatzart: [], einsatzkriterien: [] },
};

const block = (key: string): TemplateItem => ({
  kind: "block",
  key,
  label: key,
});
const SIGNATURE_FIELD: TemplateItem = {
  kind: "field",
  key: "personal.unterschrift-1",
  label: "Unterschrift Personal 1",
  required: false,
  extraChoices: [],
};

/** Kopf einer PNG-Datei mit den genannten Maßen; mehr liest die Prüfung nicht. */
function pngHeader(width: number, height: number): Buffer {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12, "latin1");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  header[24] = 8;
  header[25] = 6;
  return header;
}

const png = (width = 600, height = 220) =>
  `data:image/png;base64,${pngHeader(width, height).toString("base64")}`;

const normalize = (item: TemplateItem, value: unknown) =>
  normalizeRecordValue(item, SNAPSHOT, value);

const rejects = (item: TemplateItem, value: unknown) =>
  expect(() => normalize(item, value)).toThrow(ValidationError);

describe("normalizeRecordValue for signatures", () => {
  it("takes a PNG of the signature pad's size", () => {
    expect(normalize(SIGNATURE_FIELD, { image: png() })).toEqual({
      image: png(),
    });
    expect(
      normalize(SIGNATURE_FIELD, {
        image: png(SIGNATURE_MAX_WIDTH, SIGNATURE_MAX_HEIGHT),
      }),
    ).toEqual({ image: png(SIGNATURE_MAX_WIDTH, SIGNATURE_MAX_HEIGHT) });
  });

  it("refuses an image larger than the pad, which would only cost memory", () => {
    rejects(SIGNATURE_FIELD, { image: png(SIGNATURE_MAX_WIDTH + 1, 220) });
    rejects(SIGNATURE_FIELD, { image: png(600, SIGNATURE_MAX_HEIGHT + 1) });
    rejects(SIGNATURE_FIELD, { image: png(50_000, 50_000) });
    rejects(SIGNATURE_FIELD, { image: png(0, 220) });
  });

  it("refuses what only claims to be a PNG", () => {
    rejects(SIGNATURE_FIELD, {
      image: `data:image/png;base64,${Buffer.from("<svg/>").toString("base64")}`,
    });
    rejects(SIGNATURE_FIELD, { image: "/patientenauskunft/x/1" });
  });
});

describe("normalizeRecordValue for declaration blocks", () => {
  it("takes consent, checkboxes and a PNG signature", () => {
    const value = { consent: "ja", unable: false, signature: { image: png() } };
    expect(normalize(block("einwilligung"), value)).toEqual(value);
    expect(
      normalize(block("aufklaerung"), {
        understood: true,
        signature: { image: png() },
      }),
    ).toEqual({ understood: true, signature: { image: png() } });
    expect(normalize(block("verweigerung"), {})).toEqual({});
  });

  it("checks the signature inside like a signature field", () => {
    for (const image of [
      "/patientenauskunft/0b7c2c9e-4d55-4f0a-9a43-1f2e3d4c5b6a/1",
      "https://example.org/x.png",
      `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`,
      png(50_000, 50_000),
    ]) {
      rejects(block("verweigerung"), { signature: { image } });
    }
  });

  it("refuses wrong types", () => {
    rejects(block("einwilligung"), { consent: "vielleicht" });
    rejects(block("aufklaerung"), { understood: "ja" });
    rejects(block("einwilligung"), { unable: 1 });
  });
});

describe("normalizeRecordValue for the other blocks", () => {
  const assessment = {
    id: "a1",
    at: "2026-12-05T10:00:00.000Z",
    findings: { "x-blutung": ["keine"] },
    measures: { x: ["Druckverband"] },
    notes: { a: "frei" },
    vitals: { hf: "80" },
    gcs: { augen: 4 },
  };

  it("takes what the capture sends", () => {
    const values: [string, unknown][] = [
      ["xabcde", { assessments: [assessment] }],
      [
        "sampler",
        {
          choices: { "s-symptome": ["Schmerz"] },
          notes: { s: "seit gestern" },
        },
      ],
      [
        "messwerte",
        {
          columns: [{ id: "c1", at: "2026-12-05T10:00:00.000Z" }],
          rows: [{ id: "r1", label: "EtCO₂" }],
          cells: { hf: { c1: "80" } },
        },
      ],
      [
        "massnahmen",
        { items: [{ id: "m1", at: "2026-12-05T10:00:00.000Z", text: "EKG" }] },
      ],
      [
        "koerperskizze",
        {
          marks: [
            { id: "k1", side: "vorn", x: 0.4, y: 0.2, note: "Schürfung" },
          ],
        },
      ],
    ];
    for (const [key, value] of values) {
      expect(normalize(block(key), value)).toEqual(value);
    }
  });

  it("refuses shapes the view and the PDF/A cannot show", () => {
    const bad: [string, unknown][] = [
      ["xabcde", { assessments: {} }],
      ["xabcde", { assessments: [{ ...assessment, at: 5 }] }],
      ["xabcde", { assessments: [{ ...assessment, at: "gestern" }] }],
      [
        "xabcde",
        {
          assessments: [
            { ...assessment, findings: { "x-blutung": "arteriell" } },
          ],
        },
      ],
      ["xabcde", { assessments: [{ ...assessment, vitals: undefined }] }],
      ["xabcde", { assessments: [{ ...assessment, gcs: { augen: "4" } }] }],
      ["sampler", { choices: { s: "Schmerz" } }],
      ["sampler", { notes: { s: 3 } }],
      ["messwerte", { columns: [{ id: "c1" }] }],
      ["messwerte", { cells: { hf: "80" } }],
      ["messwerte", { rows: [{ id: "r1", label: ["x"] }] }],
      ["massnahmen", { items: [{ id: "m1", at: "2026-12-05", text: null }] }],
      [
        "koerperskizze",
        { marks: [{ id: "k1", side: "oben", x: 0.4, y: 0.2, note: "" }] },
      ],
      [
        "koerperskizze",
        { marks: [{ id: "k1", side: "vorn", x: "0.4", y: 0.2, note: "" }] },
      ],
      ["unbekannt", {}],
    ];
    for (const [key, value] of bad) rejects(block(key), value);
  });
});
