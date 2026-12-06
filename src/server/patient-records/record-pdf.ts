import PDFDocument from "pdfkit";
import sharp from "sharp";
import { withFrameOperationNumber } from "@/frame-operations/frame-operation-number";
import {
  bodyMapOf,
  declarationOf,
  GCS,
  gcsSum,
  measuresOf,
  SAMPLER,
  samplerOf,
  VITAL_SIGNS,
  vitalsColumns,
  vitalsOf,
  XABCDE,
  type XabcdeAssessment,
  xabcdeOf,
} from "@/patient-records/blocks";
import { CLOSURE_LABELS, recordLabel } from "@/patient-records/closures";
import {
  catalogBlock,
  PROTOCOL_KIND_LABELS,
} from "@/patient-records/field-catalog";
import { formatValue, timeOfDay } from "@/patient-records/record-format";
import {
  isEmptyValue,
  isSignature,
  itemKey,
  itemType,
  keyLabel,
  templateItems,
} from "@/patient-records/record-values";
import {
  renderDeclarationText,
  type TemplateBlockItem,
} from "@/patient-records/template";
import {
  ARCHIVE_FONTS_DIR,
  ARCHIVE_PDFA,
  archiveTime,
} from "@/server/archive/archive-pdf";
import type { RecordRead } from "./read-log";
import type { RecordDetail } from "./records";
import { SIGNATURE_MAX_HEIGHT, SIGNATURE_MAX_WIDTH } from "./value-validation";

/** Die PDF/A-Stufe eines Protokolls, wie beim Archiv des Rahmeneinsatzes. */
export const RECORD_PDFA = ARCHIVE_PDFA;

const REGULAR = "Regular";
const BOLD = "Bold";
const MARGIN = 50;
const FOOTER_HEIGHT = 30;
const DIMMED = "#555555";
const BLACK = "#000000";

export interface RecordPdfInput {
  /** „2026-014“: macht „P 12“ über alle Rahmeneinsätze eindeutig. */
  frameOperationNumber: string;
  frameOperationName: string;
  /** Das Protokoll, ungekürzt: auch Name und Anschrift unter „Erhöhter Vertraulichkeit“. */
  record: RecordDetail;
  /**
   * Die Lesezugriffe; nur für eine Auskunft an den Patienten. Das PDF/A der
   * Ablage enthält sie nicht, weil nach ihm noch gelesen wird.
   */
  reads?: RecordRead[];
  /** Ob der Rahmeneinsatz schon zu Ende ist; sonst ist ein offenes Protokoll einfach offen. */
  frameOperationClosed?: boolean;
}

/**
 * Setzt ein Patientenprotokoll als PDF/A-2b (Spezifikation 20, Entscheidung
 * 19): Kopf, die Abschnitte der Vorlagenfassung mit allen ausgefüllten
 * Feldern, Bausteinen und Unterschriften als Bild, dann Versorgungskette,
 * Änderungsverlauf und Nachträge, für eine Auskunft auch die Lesezugriffe.
 * Jede Seite nennt Protokoll, Rahmeneinsatz, Seitenzahl und Zeitpunkt.
 */
export async function renderRecordPdf(
  input: RecordPdfInput,
  generatedAt: Date,
): Promise<Buffer> {
  const { record } = input;
  const label = recordLabel(record.number);
  const auskunft = input.reads !== undefined;
  const title = `${PROTOCOL_KIND_LABELS[record.kind]} ${label}`;
  const images = await signatureImages(record);
  const doc = new PDFDocument({
    size: "A4",
    pdfVersion: "1.7",
    subset: RECORD_PDFA,
    lang: "de-DE",
    bufferPages: true,
    margins: {
      top: MARGIN,
      left: MARGIN,
      right: MARGIN,
      bottom: MARGIN + FOOTER_HEIGHT,
    },
    info: {
      Title: `${auskunft ? "Auskunft" : "Patientenprotokoll"} – ${title} – ${input.frameOperationName}`,
      Subject: auskunft
        ? "Auskunft über ein Patientenprotokoll"
        : "Patientenprotokoll zur Ablage",
      Creator: "Lageführung",
      CreationDate: generatedAt,
      ModDate: generatedAt,
    },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont(REGULAR, `${ARCHIVE_FONTS_DIR}/LiberationSans-Regular.ttf`);
  doc.registerFont(BOLD, `${ARCHIVE_FONTS_DIR}/LiberationSans-Bold.ttf`);

  if (auskunft) {
    doc.font(BOLD).fontSize(11).fillColor(DIMMED).text("Auskunft");
  }
  doc.font(BOLD).fontSize(16).fillColor(BLACK).text(title).moveDown(0.4);
  fields(doc, head(input));

  const content = record.template.content;
  for (const section of content.sections) {
    const filled = section.items.filter(
      (item) => !isEmptyValue(record.values[itemKey(item)]),
    );
    if (filled.length === 0) continue;
    heading(doc, section.title);
    for (const item of filled) {
      const value = record.values[itemKey(item)];
      if (item.kind === "block") {
        block(
          doc,
          item,
          record,
          item.label === section.title ? null : item.label,
          images,
        );
        continue;
      }
      if (isSignature(value)) {
        signature(doc, item.label, value.image, images);
        continue;
      }
      fields(doc, [[item.label, formatValue(itemType(item), value)]], 0.1);
    }
    doc.moveDown(0.5);
  }

  heading(doc, "Versorgungskette");
  for (const h of record.holders) {
    line(
      doc,
      h.until
        ? `${archiveTime(h.since)} bis ${archiveTime(h.until)}: ${h.holder}`
        : `ab ${archiveTime(h.since)}: ${h.holder}`,
    );
  }
  doc.moveDown(0.5);

  if (record.placements.length > 0) {
    heading(doc, "Bereiche der UHS");
    for (const p of record.placements) {
      line(
        doc,
        `${p.until ? `${archiveTime(p.since)} bis ${archiveTime(p.until)}` : `ab ${archiveTime(p.since)}`}: ${p.section} (${p.placedBy})`,
      );
    }
    doc.moveDown(0.5);
  }

  heading(doc, "Änderungsverlauf");
  const items = templateItems(content);
  if (record.history.length === 0) dimmed(doc, "Keine Änderungen.");
  for (const change of record.history) {
    const item = items.get(change.key);
    const shown = catalogBlock(change.key)
      ? "Baustein geändert"
      : isEmptyValue(change.value)
        ? "(leer)"
        : formatValue(item ? itemType(item) : null, change.value);
    doc
      .font(REGULAR)
      .fontSize(8)
      .fillColor(DIMMED)
      .text(
        `${archiveTime(change.changedAt)} · ${change.changedBy} · ${change.device}`,
      )
      .fontSize(9)
      .fillColor(BLACK)
      .text(`${keyLabel(content, change.key)}: ${shown}`)
      .moveDown(0.2);
  }
  doc.moveDown(0.5);

  if (record.addenda.length > 0) {
    heading(doc, "Nachträge");
    for (const addendum of record.addenda) {
      doc
        .font(REGULAR)
        .fontSize(8)
        .fillColor(DIMMED)
        .text(`${archiveTime(addendum.createdAt)} · ${addendum.createdBy}`)
        .fontSize(10)
        .fillColor(BLACK)
        .text(addendum.text)
        .moveDown(0.3);
    }
  }

  if (input.reads) {
    heading(doc, "Lesezugriffe");
    if (input.reads.length === 0) dimmed(doc, "Keine Lesezugriffe.");
    for (const read of input.reads) {
      line(
        doc,
        `${archiveTime(read.readAt)} · ${read.reader} · ${read.device}`,
      );
    }
  }

  footer(
    doc,
    `${withFrameOperationNumber(input.frameOperationNumber, label)} · ${input.frameOperationName}`,
    generatedAt,
  );
  doc.end();
  return done;
}

function head(input: RecordPdfInput): [string, string | null][] {
  const { record } = input;
  const closed = input.frameOperationClosed ?? true;
  const status =
    record.status === "abgeschlossen" && record.closure && record.closedAt
      ? `${CLOSURE_LABELS[record.closure]}, ${archiveTime(record.closedAt)}${record.closedBy ? ` von ${record.closedBy}` : ""}`
      : closed
        ? "bei Ende des Rahmeneinsatzes nicht abgeschlossen"
        : "offen";
  return [
    [
      "Rahmeneinsatz",
      `${input.frameOperationNumber} ${input.frameOperationName}`,
    ],
    ["Organisation", record.template.snapshot.organization || null],
    [
      "Angelegt",
      `${archiveTime(record.createdAt)} von ${record.createdBy}${record.lateEntry ? " (nacherfasst von Papier)" : ""}`,
    ],
    ["Abschluss", status],
    [
      "Einsatz",
      record.incident
        ? `E ${record.incident.number} ${record.incident.title}`
        : null,
    ],
    [
      "Vorlage",
      `Fassung ${record.template.version} vom ${archiveTime(record.template.publishedAt)}`,
    ],
  ];
}

/**
 * Eine Unterschrift als PNG ohne Transparenz, auf Weiß (PDF/A). Nur ein PNG
 * in den Maßen des Unterschriftsfelds: Ein anderes Format oder ein riesiges
 * Bild, das entpackt nur Speicher kostet, gilt als unlesbar.
 */
async function signaturePng(data: Buffer): Promise<Buffer> {
  const { format, width = 0, height = 0 } = await sharp(data).metadata();
  if (
    format !== "png" ||
    width > SIGNATURE_MAX_WIDTH ||
    height > SIGNATURE_MAX_HEIGHT
  ) {
    throw new Error("Keine Unterschrift im erwarteten Format.");
  }
  return sharp(data, {
    limitInputPixels: SIGNATURE_MAX_WIDTH * SIGNATURE_MAX_HEIGHT,
  })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
}

/** Die Unterschriften als PNG ohne Transparenz, auf Weiß (PDF/A). */
async function signatureImages(
  record: RecordDetail,
): Promise<Map<string, Buffer>> {
  const found = new Set<string>();
  for (const value of Object.values(record.values)) {
    if (isSignature(value)) found.add(value.image);
    const nested = declarationOf(value).signature;
    if (isSignature(nested)) found.add(nested.image);
  }
  const images = new Map<string, Buffer>();
  for (const image of found) {
    const data = Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
    try {
      images.set(image, await signaturePng(data));
    } catch {
      // Ein unlesbares Bild steht als Hinweis im PDF, statt es zu verhindern.
    }
  }
  return images;
}

function signature(
  doc: PDFKit.PDFDocument,
  label: string,
  image: string,
  images: Map<string, Buffer>,
): void {
  const png = images.get(image);
  // Beschriftung und Bild auf derselben Seite.
  if (png && doc.y + 90 > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
  doc.font(BOLD).fontSize(10).fillColor(BLACK).text(`${label}:`, MARGIN);
  if (!png) {
    dimmed(doc, "Unterschrift nicht lesbar.");
    return;
  }
  doc.image(png, MARGIN, doc.y, { fit: [200, 70] });
  doc.y += 74;
  doc.x = MARGIN;
}

function block(
  doc: PDFKit.PDFDocument,
  item: TemplateBlockItem,
  record: RecordDetail,
  label: string | null,
  images: Map<string, Buffer>,
): void {
  const value = record.values[item.key];
  if (label) doc.font(BOLD).fontSize(10).fillColor(BLACK).text(label);
  switch (item.key) {
    case "xabcde":
      for (const a of xabcdeOf(value).assessments) assessment(doc, a);
      return;
    case "messwerte":
      vitalsTable(doc, record);
      return;
    case "sampler": {
      const sampler = samplerOf(value);
      for (const area of SAMPLER) {
        const chosen = area.groups.flatMap((g) => sampler.choices[g.id] ?? []);
        const note = sampler.notes[area.letter] ?? "";
        if (chosen.length === 0 && !note.trim()) continue;
        line(
          doc,
          `${area.letter.toUpperCase()} ${area.title}: ${[chosen.join(", "), note].filter(Boolean).join(" – ")}`,
        );
      }
      return;
    }
    case "massnahmen":
      for (const m of measuresOf(value).items) {
        line(doc, `${timeOfDay(m.at)} ${m.text}`);
      }
      return;
    case "koerperskizze":
      bodyMapOf(value).marks.forEach((m, i) => {
        line(
          doc,
          `${i + 1} ${m.side}: ${m.note} (Lage ${Math.round(m.x * 100)} % von links, ${Math.round(m.y * 100)} % von oben)`,
        );
      });
      return;
    case "verweigerung":
    case "einwilligung":
    case "aufklaerung": {
      const declaration = declarationOf(value);
      const text = record.template.snapshot.texts[item.key];
      if (text) {
        doc
          .font(REGULAR)
          .fontSize(9)
          .fillColor(BLACK)
          .text(
            renderDeclarationText(
              text.body,
              record.template.snapshot.organization,
            ),
          );
        doc
          .fontSize(7)
          .fillColor(DIMMED)
          .text(`Erklärungstext Fassung ${text.version}`);
      }
      if (declaration.consent)
        line(doc, `Einwilligung: ${declaration.consent}`);
      if (declaration.unable) {
        line(doc, "Patient ist nicht in der Lage zuzustimmen oder abzulehnen.");
      }
      if (declaration.understood) line(doc, "Hinweise verstanden.");
      if (isSignature(declaration.signature)) {
        signature(
          doc,
          "Unterschrift Patient",
          declaration.signature.image,
          images,
        );
      }
      return;
    }
  }
}

function assessment(doc: PDFKit.PDFDocument, a: XabcdeAssessment): void {
  const gcs = gcsSum(a.gcs ?? {});
  doc
    .font(BOLD)
    .fontSize(9)
    .fillColor(BLACK)
    .text(`Beurteilung ${timeOfDay(a.at)}`);
  for (const area of XABCDE) {
    const parts = [
      ...area.findings.flatMap((g) =>
        (a.findings?.[g.id] ?? []).map((f) => `${g.label}: ${f}`),
      ),
      ...area.vitals
        .filter((v) => a.vitals?.[v.id])
        .map((v) => `${v.label} ${a.vitals[v.id]} ${v.unit}`),
    ];
    if (area.letter === "d" && gcs !== null) {
      parts.push(`GCS ${gcs} (${GCS.map((g) => a.gcs[g.id]).join("/")})`);
    }
    const measures = a.measures?.[area.letter] ?? [];
    if (measures.length > 0) parts.push(`Maßnahmen: ${measures.join(", ")}`);
    const note = a.notes?.[area.letter] ?? "";
    if (note.trim()) parts.push(note);
    if (parts.length > 0) {
      line(doc, `${area.letter.toUpperCase()} ${parts.join(" · ")}`);
    }
  }
}

function vitalsTable(doc: PDFKit.PDFDocument, record: RecordDetail): void {
  const vitals = vitalsOf(record.values.messwerte);
  const xabcde = xabcdeOf(record.values.xabcde);
  const columns = vitalsColumns(vitals, xabcde);
  const cell = (rowId: string, column: (typeof columns)[number]) =>
    column.fromAssessment
      ? (xabcde.assessments.find((a) => a.id === column.id)?.vitals?.[rowId] ??
        "")
      : (vitals.cells[rowId]?.[column.id] ?? "");
  const rows = [
    ...VITAL_SIGNS.map((v) => ({ id: v.id, label: `${v.label} (${v.unit})` })),
    ...vitals.rows,
  ];
  // Je Zeitpunkt eine Zeile: so passt die Tabelle auch bei vielen Messungen.
  for (const column of columns) {
    const values = rows
      .map((r) => [r.label, cell(r.id, column)] as const)
      .filter(([, v]) => v.trim() !== "")
      .map(([label, v]) => `${label} ${v}`);
    if (values.length === 0) continue;
    line(
      doc,
      `${timeOfDay(column.at)}${column.fromAssessment ? " (ABCDE)" : ""}: ${values.join(" · ")}`,
    );
  }
}

function fields(
  doc: PDFKit.PDFDocument,
  rows: [label: string, value: string | null][],
  after = 0.8,
): void {
  for (const [label, value] of rows) {
    if (value === null || value === "") continue;
    doc
      .font(BOLD)
      .fontSize(10)
      .fillColor(BLACK)
      .text(`${label}: `, { continued: true })
      .font(REGULAR)
      .text(value);
  }
  doc.moveDown(after);
}

function line(doc: PDFKit.PDFDocument, text: string): void {
  doc.font(REGULAR).fontSize(9).fillColor(BLACK).text(text);
}

function heading(doc: PDFKit.PDFDocument, text: string): void {
  doc.font(BOLD).fontSize(12).fillColor(BLACK).text(text, MARGIN).moveDown(0.3);
}

function dimmed(doc: PDFKit.PDFDocument, text: string): void {
  doc.font(REGULAR).fontSize(9).fillColor(DIMMED).text(text).moveDown(0.3);
}

function footer(
  doc: PDFKit.PDFDocument,
  name: string,
  generatedAt: Date,
): void {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    const { width, height } = doc.page;
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font(REGULAR)
      .fontSize(8)
      .fillColor(DIMMED)
      .text(
        `${name} · erzeugt ${archiveTime(generatedAt)}`,
        MARGIN,
        height - MARGIN,
        { width: width - 2 * MARGIN, lineBreak: false },
      )
      .text(`Seite ${i + 1} von ${count}`, MARGIN, height - MARGIN, {
        width: width - 2 * MARGIN,
        align: "right",
        lineBreak: false,
      });
    doc.page.margins.bottom = bottom;
  }
}
