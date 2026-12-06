import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES } from "@/patient-records/default-templates";
import { archiveTime } from "@/server/archive/archive-pdf";
import { RECORD_PDFA, renderRecordPdf } from "./record-pdf";
import type { RecordDetail } from "./records";

const at = (iso: string) => new Date(iso);
const GENERATED = at("2026-12-05T18:45:00Z");

let signature = "";

beforeAll(async () => {
  const png = await sharp({
    create: {
      width: 40,
      height: 20,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();
  signature = `data:image/png;base64,${png.toString("base64")}`;
});

function record(over: Partial<RecordDetail> = {}): RecordDetail {
  return {
    id: "6f1f8a3e-6c1e-4b8e-9d1f-0a2b3c4d5e6f",
    frameOperationId: "0b7c2c9e-4d55-4f0a-9a43-1f2e3d4c5b6a",
    number: 12,
    kind: "patientenprotokoll",
    status: "abgeschlossen",
    closure: "rettungsdienst",
    holder: "UHS 1",
    lateEntry: false,
    createdAt: at("2026-12-05T10:00:00Z"),
    createdBy: "UHS 1 · UHS-Gerät 2 · Anna",
    closedAt: at("2026-12-05T11:30:00Z"),
    closedBy: "UHS 1 · UHS-Gerät 2 · Anna",
    template: {
      id: "1c1c1c1c-1c1c-4c1c-9c1c-1c1c1c1c1c1c",
      kind: "patientenprotokoll",
      version: 3,
      publishedAt: at("2026-12-01T10:00:00Z"),
      publishedBy: "admin",
      content: DEFAULT_TEMPLATES.patientenprotokoll,
      snapshot: {
        organization: "DRK-Kreisverband Ludwigsburg e.V.",
        texts: {
          verweigerung: {
            version: 2,
            body: "Ich lehne die Maßnahmen von {Organisation} ab.",
          },
        },
        statistics: { einsatzart: [], einsatzkriterien: [] },
      },
    },
    incident: { id: "e", number: 3, title: "Läufer gestürzt" },
    values: {
      "personalien.vorname": "Max",
      "personalien.nachname": "Maier",
      "personalien.geburtsdatum": "1980-12-05",
      "personalien.vertraulich": true,
      "befund.verdachtsdiagnose": "Unterzuckerung",
      "befund.naca": "NACA III",
      "uebergabe.funkrufname": "RTW 1/83-1",
      "personal.unterschrift-1": { image: signature },
      xabcde: {
        assessments: [
          {
            id: "a1",
            at: "2026-12-05T10:05:00Z",
            findings: { "b-atmung": ["Tachypnoe / Hyperventilation"] },
            measures: { b: ["Sauerstoffgabe"] },
            notes: {},
            vitals: { af: "24", bz: "45" },
            gcs: { augen: 4, verbal: 5, motorik: 6 },
          },
        ],
      },
      messwerte: {
        columns: [{ id: "c1", at: "2026-12-05T10:20:00Z" }],
        rows: [{ id: "eigen-schmerz", label: "Schmerz" }],
        cells: { hf: { c1: "96" }, "eigen-schmerz": { c1: "4" } },
      },
      massnahmen: {
        items: [{ id: "m1", at: "2026-12-05T10:10:00Z", text: "Glukose oral" }],
      },
      sampler: {
        choices: { "a-allergien": ["Latex"] },
        notes: { m: "Insulin" },
      },
      koerperskizze: {
        marks: [
          { id: "k1", side: "vorn", x: 0.5, y: 0.2, note: "Schürfwunde" },
        ],
      },
      verweigerung: { signature: { image: signature } },
    },
    versions: {},
    history: [
      {
        id: "h1",
        key: "befund.verdachtsdiagnose",
        value: "Kreislauf",
        changedAt: at("2026-12-05T10:02:00Z"),
        changedBy: "UHS 1 · UHS-Gerät 2 · Anna",
        device: "UHS-Gerät 2",
      },
      {
        id: "h2",
        key: "befund.verdachtsdiagnose",
        value: "Unterzuckerung",
        changedAt: at("2026-12-05T10:06:00Z"),
        changedBy: "UHS 1 · UHS-Gerät 2 · Bert",
        device: "UHS-Gerät 2",
      },
      {
        id: "h3",
        key: "xabcde",
        value: {},
        changedAt: at("2026-12-05T10:07:00Z"),
        changedBy: "UHS 1 · UHS-Gerät 2 · Bert",
        device: "UHS-Gerät 2",
      },
    ],
    holders: [
      {
        holder: "Helfer 3",
        stationId: null,
        since: at("2026-12-05T10:00:00Z"),
        until: at("2026-12-05T10:15:00Z"),
      },
      {
        holder: "UHS 1",
        stationId: "s",
        since: at("2026-12-05T10:15:00Z"),
        until: null,
      },
    ],
    placements: [
      {
        section: "UHS 1 · Sichtung",
        since: at("2026-12-05T10:16:00Z"),
        until: at("2026-12-05T10:30:00Z"),
        placedBy: "UHS 1 · UHS-Gerät 1 · Carla",
      },
      {
        section: "UHS 1 · Behandlung liegend",
        since: at("2026-12-05T10:30:00Z"),
        until: null,
        placedBy: "UHS 1 · UHS-Gerät 1 · Carla",
      },
    ],
    addenda: [
      {
        text: "BZ-Wert nachgetragen",
        createdAt: at("2026-12-05T12:00:00Z"),
        createdBy: "UHS 1 · UHS-Gerät 1 · Carla",
      },
    ],
    access: { read: true, write: false, addend: false, confidential: true },
    confidentialHidden: false,
    ...over,
  };
}

async function pagesOf(pdf: Buffer): Promise<string[]> {
  const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    pages.push(
      items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " "),
    );
  }
  return pages;
}

const textOf = async (pdf: Buffer) => (await pagesOf(pdf)).join(" ");

const render = (over: Partial<RecordDetail> = {}, reads = undefined) =>
  renderRecordPdf(
    {
      frameOperationNumber: "2026-014",
      frameOperationName: "Stadtlauf",
      record: record(over),
      reads,
    },
    GENERATED,
  );

describe("renderRecordPdf", () => {
  it("declares itself PDF/A-2b with embedded fonts and the signatures as images", async () => {
    const pdf = await render();
    const raw = pdf.toString("latin1");
    expect(RECORD_PDFA).toBe("PDF/A-2b");
    expect(raw).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(raw).toContain("/OutputIntents");
    expect(raw).toContain("/FontFile2");
    expect(raw).not.toMatch(/\/BaseFont \/Helvetica/);
    expect(raw.match(/\/Subtype \/Image/g)?.length).toBe(2);
    // Unterschriften ohne Transparenz, auf Weiß.
    expect(raw).not.toContain("/SMask");
  });

  it("opens with number, kind, Rahmeneinsatz, organization, closure and template version", async () => {
    const text = await textOf(await render());
    expect(text).toContain("Patientenprotokoll P 12");
    expect(text).toContain("Rahmeneinsatz: 2026-014 Stadtlauf");
    expect(text).toContain("DRK-Kreisverband Ludwigsburg e.V.");
    expect(text).toContain("Übergabe an den Rettungsdienst");
    expect(text).toContain(archiveTime(at("2026-12-05T11:30:00Z")));
    expect(text).toContain("Vorlage: Fassung 3");
    expect(text).toContain("Einsatz: E 3 Läufer gestürzt");
    expect(text).not.toContain("nacherfasst");
  });

  it("says when a record was still open at the end of the Rahmeneinsatz, or entered from paper", async () => {
    const text = await textOf(
      await render({
        status: "offen",
        closure: null,
        closedAt: null,
        closedBy: null,
        lateEntry: true,
      }),
    );
    expect(text).toContain("bei Ende des Rahmeneinsatzes nicht abgeschlossen");
    expect(text).toContain("nacherfasst");
  });

  it("shows the filled fields by section, including name and address, and leaves empty ones out", async () => {
    const text = await textOf(await render());
    expect(text).toContain("Vorname: Max");
    expect(text).toContain("Nachname: Maier");
    expect(text).toContain("05.12.1980");
    expect(text).toContain("Erhöhte Vertraulichkeit: ja");
    expect(text).toContain("Unterzuckerung");
    expect(text).toContain("RTW 1/83-1");
    expect(text).not.toContain("Krankenversicherung");
  });

  it("writes out the blocks: xABCDE with GCS, vital signs, measures, SAMPLER, body sketch and declarations", async () => {
    const text = await textOf(await render());
    expect(text).toContain("Beurteilung 11:05");
    expect(text).toContain("Atmung: Tachypnoe / Hyperventilation");
    expect(text).toContain("AF 24 /min");
    expect(text).toContain("GCS 15 (4/5/6)");
    expect(text).toContain("Maßnahmen: Sauerstoffgabe");
    expect(text).toMatch(/HF \(\/min\).*96/);
    expect(text).toMatch(/Schmerz.*4/);
    expect(text).toContain("11:10 Glukose oral");
    expect(text).toContain("Allergien: Latex");
    expect(text).toContain("Insulin");
    expect(text).toContain("vorn: Schürfwunde");
    expect(text).toContain(
      "Ich lehne die Maßnahmen von DRK-Kreisverband Ludwigsburg e.V. ab.",
    );
    expect(text).toContain("Erklärungstext Fassung 2");
  });

  it("ends with the chain of care, every change with who, device and when, and the addenda", async () => {
    const text = await textOf(await render());
    expect(text).toContain("Versorgungskette");
    expect(text).toContain("Helfer 3");
    expect(text).toContain("Bereiche der UHS");
    expect(text).toMatch(
      /bis .*: UHS 1 · Sichtung \(UHS 1 · UHS-Gerät 1 · Carla\)/,
    );
    expect(text).toMatch(/ab .*: UHS 1 · Behandlung liegend/);
    expect(text).toContain("Änderungsverlauf");
    expect(text).toMatch(/UHS 1 · UHS-Gerät 2 · Anna.*Kreislauf/);
    expect(text).toMatch(/Bert.*Unterzuckerung/);
    expect(text).toContain("Baustein geändert");
    expect(text).toContain("Nachträge");
    expect(text).toContain("BZ-Wert nachgetragen");
    expect(text).toContain("Carla");
    expect(text).not.toContain("Lesezugriffe");
  });

  it("leaves the Bereiche out for a record that never lay in one", async () => {
    const text = await textOf(await render({ placements: [] }));
    expect(text).not.toContain("Bereiche der UHS");
  });

  it("adds the reads for an Auskunft", async () => {
    const pdf = await renderRecordPdf(
      {
        frameOperationNumber: "2026-014",
        frameOperationName: "Stadtlauf",
        record: record(),
        reads: [
          {
            readAt: at("2026-12-05T10:30:00Z"),
            reader: "chef",
            userId: null,
            device: "Browser 3f9a1c2e",
          },
        ],
      },
      GENERATED,
    );
    const text = await textOf(pdf);
    expect(text).toContain("Auskunft");
    expect(text).toContain("Lesezugriffe");
    expect(text).toMatch(/chef.*Browser 3f9a1c2e/);
  });

  it("numbers every page and names record, Rahmeneinsatz and when it was made", async () => {
    const pages = await pagesOf(await render());
    pages.forEach((page, i) => {
      expect(page).toContain(`Seite ${i + 1} von ${pages.length}`);
      expect(page).toContain(
        `2026-014 / P 12 · Stadtlauf · erzeugt ${archiveTime(GENERATED)}`,
      );
    });
  });

  it("does not unpack a signature larger than the signature pad, which would only cost memory", async () => {
    const huge = await sharp({
      create: {
        width: 4000,
        height: 4000,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    const pdf = await render({
      values: {
        ...record().values,
        "personal.unterschrift-1": {
          image: `data:image/png;base64,${huge.toString("base64")}`,
        },
      },
    });
    expect(pdf.toString("latin1").match(/\/Subtype \/Image/g)?.length).toBe(1);
    expect(await textOf(pdf)).toContain("Unterschrift nicht lesbar.");
  });
});
