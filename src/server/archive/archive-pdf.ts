import { join } from "node:path";
import PDFDocument from "pdfkit";
import { formatEntryRoute } from "@/journal/entry-route";
import type { JournalEntryType } from "@/journal/entry-type";
import { formatStrength } from "@/strength/strength";
import type {
  ArchiveContent,
  ArchiveEntry,
  ArchiveIncident,
  ArchiveStagingRoom,
} from "./archive-content";

/** Die PDF/A-Stufe des Archivs: Schriften eingebettet, Farbprofil, XMP. */
export const ARCHIVE_PDFA = "PDF/A-2b";

/** Die eingebetteten Schriften (Liberation Sans), auch für das PDF/A eines Patientenprotokolls. */
export const ARCHIVE_FONTS_DIR = join(
  process.cwd(),
  "src/server/archive/fonts",
);
const FONTS_DIR = ARCHIVE_FONTS_DIR;
const REGULAR = "Regular";
const BOLD = "Bold";

const MARGIN = 50;
const FOOTER_HEIGHT = 30;
const DIMMED = "#555555";
const BLACK = "#000000";

const TYPE_LABELS: Record<JournalEntryType, string> = {
  manuell: "manuell",
  "rahmeneinsatz-eröffnet": "automatisch: Eröffnung",
  "rahmeneinsatz-geschlossen": "automatisch: Abschluss",
  "rahmeneinsatz-erweitert": "automatisch: Erweiterung",
  "einsatz-eröffnet": "automatisch: Einsatz eröffnet",
  "einsatz-abgeschlossen": "automatisch: Einsatz abgeschlossen",
  "einsatz-wieder-geöffnet": "automatisch: Einsatz wieder geöffnet",
  "stelle-angelegt": "automatisch: Stelle",
  "stelle-umbenannt": "automatisch: Stelle",
  stärkemeldung: "Stärkemeldung",
  "gesamtstärke-gemeldet": "Gesamtstärke",
  "fahrzeug-eingesetzt": "automatisch: Fahrzeug",
  "fahrzeug-herausgelöst": "automatisch: Fahrzeug",
  fahrzeugstatus: "automatisch: Fahrzeugstatus",
  sprechwunsch: "automatisch: Sprechwunsch",
  "sprechwunsch-quittiert": "automatisch: Sprechwunsch",
  "besatzung-geändert": "automatisch: Besatzung",
  "fahrzeug-angenommen": "automatisch: Bereitstellungsraum",
  "fahrzeug-abgegangen": "automatisch: Bereitstellungsraum",
  "patient-aufgenommen": "automatisch: Patientenprotokoll",
  "patient-übergeben": "automatisch: Patientenprotokoll",
};

const BERLIN = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Datum und Uhrzeit auf der Berliner Uhr, sekundengenau wie im Protokoll. */
export const archiveTime = (date: Date) => BERLIN.format(date);

/**
 * Setzt das Archiv eines abgeschlossenen Rahmeneinsatzes als PDF/A-2b:
 * Kopf, ETB samt früherer Fassungen und Annullierungen, je Einsatz Kopf und
 * ETB, dann das technische Einsatzprotokoll. Jede Seite nennt Seitenzahl und
 * Erzeugungszeitpunkt (`generatedAt`). Als Zwischenstand (`interim`) eines
 * laufenden Rahmeneinsatzes fehlt das technische Einsatzprotokoll, und jede
 * Seite sagt, dass sie nicht das Archiv ist.
 */
export async function renderArchivePdf(
  content: ArchiveContent,
  generatedAt: Date,
  { interim = false }: { interim?: boolean } = {},
): Promise<Buffer> {
  const title = `${content.kind === "single" ? "Einzeleinsatz" : "Rahmeneinsatz"} ${content.number} „${content.name}“`;
  const doc = new PDFDocument({
    size: "A4",
    pdfVersion: "1.7",
    subset: ARCHIVE_PDFA,
    lang: "de-DE",
    bufferPages: true,
    margins: {
      top: MARGIN,
      left: MARGIN,
      right: MARGIN,
      bottom: MARGIN + FOOTER_HEIGHT,
    },
    info: {
      Title: `Einsatzdokumentation${interim ? " – Zwischenstand" : ""} – ${title}`,
      Subject: interim
        ? "Zwischenstand des ETB"
        : "ETB und technisches Einsatzprotokoll",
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
  doc.registerFont(REGULAR, join(FONTS_DIR, "LiberationSans-Regular.ttf"));
  doc.registerFont(BOLD, join(FONTS_DIR, "LiberationSans-Bold.ttf"));

  writeHead(doc, title, content, interim ? generatedAt : null);
  if (content.kind === "single" && content.incidents[0]) {
    heading(doc, "Einsatz");
    incidentDetails(doc, content.incidents[0]);
  }
  heading(doc, "Einsatztagebuch");
  journal(doc, content.journal);
  if (content.kind === "frame") {
    for (const incident of content.incidents) {
      doc.addPage();
      heading(doc, `${incident.label} ${incident.title}`);
      incidentDetails(doc, incident);
      heading(doc, `Einsatztagebuch ${incident.label}`, 12);
      journal(doc, incident.journal);
    }
  }
  if (content.stagingRooms.length > 0) {
    doc.addPage();
    heading(doc, "Bereitstellungsräume");
    for (const room of content.stagingRooms) stagingRoom(doc, room);
  }
  if (!interim) technicalLog(doc, content);

  footer(
    doc,
    interim
      ? `${content.number} ${content.name} · Zwischenstand vom ${archiveTime(generatedAt)}, nicht das Archiv`
      : `${content.number} ${content.name} · Archiv erzeugt ${archiveTime(generatedAt)}`,
  );
  doc.end();
  return done;
}

function technicalLog(doc: PDFKit.PDFDocument, content: ArchiveContent): void {
  doc.addPage();
  heading(doc, "Technisches Einsatzprotokoll");
  if (content.log.length === 0) dimmed(doc, "Keine Einträge.");
  for (const entry of content.log) {
    doc
      .font(BOLD)
      .fontSize(9)
      .fillColor(BLACK)
      .text(archiveTime(entry.occurredAt), { continued: true })
      .font(REGULAR)
      .fillColor(DIMMED)
      .text(entry.actor ? `  ${entry.actor}` : "  System")
      .fillColor(BLACK)
      .fontSize(10)
      .text(entry.text)
      .moveDown(0.4);
  }
}

/** Der Kopf; `interimAt` ist der Stand eines Zwischenstands, sonst null. */
function writeHead(
  doc: PDFKit.PDFDocument,
  title: string,
  content: ArchiveContent,
  interimAt: Date | null,
): void {
  doc
    .font(BOLD)
    .fontSize(16)
    .fillColor(BLACK)
    .text(
      interimAt
        ? "Einsatzdokumentation – Zwischenstand"
        : "Einsatzdokumentation",
    )
    .fontSize(13)
    .text(title)
    .moveDown(0.5);
  if (content.description) {
    doc.font(REGULAR).fontSize(10).text(content.description).moveDown(0.5);
  }
  fields(doc, [
    ["Beginn", archiveTime(content.startedAt)],
    ["Stand", interimAt ? archiveTime(interimAt) : null],
    ["Abschluss", content.closedAt ? archiveTime(content.closedAt) : null],
    ["Abgeschlossen von", content.closedBy],
  ]);
}

function incidentDetails(
  doc: PDFKit.PDFDocument,
  incident: ArchiveIncident,
): void {
  fields(doc, [
    ["Einsatz", `${incident.label} ${incident.title}`],
    ["Stichwort", incident.keyword],
    ["Ort", incident.address],
    ["Melder", incident.reporter],
    ["Abschnitt", incident.section],
    ["Meldung", archiveTime(incident.reportedAt)],
    [
      "Eröffnet",
      `${archiveTime(incident.openedAt)}${incident.openedBy ? ` von ${incident.openedBy}` : ""}`,
    ],
    [
      "Abgeschlossen",
      incident.closedAt
        ? `${archiveTime(incident.closedAt)}${incident.closedBy ? ` von ${incident.closedBy}` : ""}`
        : null,
    ],
  ]);
}

function stagingRoom(doc: PDFKit.PDFDocument, room: ArchiveStagingRoom): void {
  heading(doc, room.name, 12);
  if (room.stays.length === 0) dimmed(doc, "Keine Fahrzeuge.");
  for (const stay of room.stays) {
    doc
      .font(BOLD)
      .fontSize(10)
      .fillColor(BLACK)
      .text(
        [
          stay.callSign,
          stay.vehicleType,
          stay.organizationalUnitName,
          formatStrength(stay.crew),
          stay.foreign ? "Fremdfahrzeug" : null,
        ]
          .filter(Boolean)
          .join(" · "),
      );
    const contact = [stay.contactName, stay.contactPhone]
      .filter(Boolean)
      .join(", ");
    fields(
      doc,
      [
        ["Eingetroffen", `${archiveTime(stay.arrivedAt)} (${stay.acceptedBy})`],
        ["Ansprechpartner", contact || null],
        ["Bemerkung", stay.note],
        [
          "Abgang",
          stay.departedAt
            ? `${archiveTime(stay.departedAt)}${stay.departure ? ` ${stay.departure}` : ""}`
            : "bei Abschluss noch im Raum",
        ],
      ],
      0.5,
    );
  }
}

function fields(
  doc: PDFKit.PDFDocument,
  rows: [label: string, value: string | null][],
  after = 0.8,
): void {
  for (const [label, value] of rows) {
    if (value === null) continue;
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

function heading(doc: PDFKit.PDFDocument, text: string, size = 14): void {
  doc
    .font(BOLD)
    .fontSize(size)
    .fillColor(BLACK)
    .text(text, MARGIN)
    .moveDown(0.4);
}

function dimmed(doc: PDFKit.PDFDocument, text: string): void {
  doc.font(REGULAR).fontSize(10).fillColor(DIMMED).text(text).moveDown(0.5);
}

function journal(doc: PDFKit.PDFDocument, entries: ArchiveEntry[]): void {
  if (entries.length === 0) dimmed(doc, "Keine Einträge.");
  for (const entry of entries) journalEntry(doc, entry);
}

function journalEntry(doc: PDFKit.PDFDocument, entry: ArchiveEntry): void {
  const annulled = entry.state === "annulliert";
  doc
    .font(BOLD)
    .fontSize(10)
    .fillColor(BLACK)
    .text(`#${entry.number}`, { continued: true })
    .font(REGULAR)
    .fillColor(DIMMED)
    .text(
      [
        `  ${archiveTime(entry.createdAt)}`,
        entry.author,
        TYPE_LABELS[entry.type],
        annulled ? "ANNULLIERT" : null,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  for (const revision of entry.revisions) {
    route(doc, revision, true);
    doc
      .font(REGULAR)
      .fontSize(10)
      .fillColor(DIMMED)
      .text(revision.text, { strike: true, continued: true })
      .text(
        `  (Fassung vom ${archiveTime(revision.createdAt)}${revision.author ? `, ${revision.author}` : ""})`,
        { strike: false },
      );
  }
  route(doc, entry, annulled);
  doc
    .font(REGULAR)
    .fontSize(10)
    .fillColor(annulled ? DIMMED : BLACK)
    .text(entry.text, { strike: annulled });
  if (!annulled && entry.editedAt) {
    doc
      .fontSize(8)
      .fillColor(DIMMED)
      .text(`korrigiert ${archiveTime(entry.editedAt)}`);
  }
  if (annulled && entry.annulledAt) {
    doc
      .fontSize(8)
      .fillColor(DIMMED)
      .text(
        `annulliert ${archiveTime(entry.annulledAt)}${entry.annulledBy ? `, ${entry.annulledBy}` : ""}`,
      );
  }
  doc.fillColor(BLACK).moveDown(0.5);
}

function route(
  doc: PDFKit.PDFDocument,
  value: Parameters<typeof formatEntryRoute>[0],
  struck: boolean,
): void {
  const shown = formatEntryRoute(value);
  if (!shown) return;
  const parts = [shown.parties, shown.channel && `Weg: ${shown.channel}`];
  doc
    .font(REGULAR)
    .fontSize(9)
    .fillColor(DIMMED)
    .text(parts.filter(Boolean).join(" · "), { strike: struck });
}

function footer(doc: PDFKit.PDFDocument, text: string): void {
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    const { width, height } = doc.page;
    const bottom = doc.page.margins.bottom;
    // Ohne unteren Rand, sonst bricht der Text in eine neue Seite um.
    doc.page.margins.bottom = 0;
    doc
      .font(REGULAR)
      .fontSize(8)
      .fillColor(DIMMED)
      .text(text, MARGIN, height - MARGIN, {
        width: width - 2 * MARGIN,
        lineBreak: false,
      })
      .text(`Seite ${i + 1} von ${count}`, MARGIN, height - MARGIN, {
        width: width - 2 * MARGIN,
        align: "right",
        lineBreak: false,
      });
    doc.page.margins.bottom = bottom;
  }
}
