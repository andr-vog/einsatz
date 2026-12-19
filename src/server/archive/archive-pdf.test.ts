import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import type { ArchiveContent, ArchiveEntry } from "./archive-content";
import { ARCHIVE_PDFA, archiveTime, renderArchivePdf } from "./archive-pdf";

const at = (iso: string) => new Date(iso);
const GENERATED = at("2026-11-30T18:45:00Z");

const entry = (over: Partial<ArchiveEntry> = {}): ArchiveEntry => ({
  number: "1",
  createdAt: at("2026-11-30T08:00:00Z"),
  type: "manuell",
  state: "gueltig",
  author: "anna",
  text: "Lage erkundet",
  sender: null,
  recipient: null,
  channel: null,
  editedAt: null,
  annulledAt: null,
  annulledBy: null,
  revisions: [],
  recordedAt: null,
  afterClose: false,
  ...over,
});

const content = (over: Partial<ArchiveContent> = {}): ArchiveContent => ({
  number: "2026-014",
  name: "Übung „Nord“",
  description: "Sanitätsdienst Stadtlauf",
  kind: "frame",
  startedAt: at("2026-11-30T07:00:00Z"),
  closedAt: at("2026-11-30T18:00:00Z"),
  closedBy: "chef",
  journal: [entry()],
  incidents: [],
  stagingRooms: [],
  uhs: [],
  tracks: [],
  assignments: [],
  log: [
    {
      occurredAt: at("2026-11-30T07:05:00Z"),
      actor: "chef",
      text: "Fahrzeug „Rotkreuz Steinheim 83-1“ eingesetzt",
    },
  ],
  ...over,
});

/** Die Seiten des PDFs als Text, je Seite eine Zeichenkette. */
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

describe("renderArchivePdf", () => {
  it("declares itself PDF/A-2b with embedded fonts", async () => {
    const pdf = await renderArchivePdf(content(), GENERATED);
    const raw = pdf.toString("latin1");

    expect(raw.startsWith("%PDF-1.7")).toBe(true);
    expect(ARCHIVE_PDFA).toBe("PDF/A-2b");
    expect(raw).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(raw).toContain("<pdfaid:conformance>B</pdfaid:conformance>");
    expect(raw).toContain("/OutputIntents");
    expect(raw).toContain("/FontFile2");
    expect(raw).not.toMatch(/\/BaseFont \/Helvetica/);
  });

  it("opens with the Rahmeneinsatz, its description, start, close and who closed it", async () => {
    const text = await textOf(await renderArchivePdf(content(), GENERATED));

    expect(text).toContain("Einsatzdokumentation");
    expect(text).toContain("Rahmeneinsatz 2026-014 „Übung „Nord““");
    expect(text).toContain("Sanitätsdienst Stadtlauf");
    expect(text).toContain("Beginn: 30.11.2026, 08:00:00");
    expect(text).toContain("Abschluss: 30.11.2026, 19:00:00");
    expect(text).toContain("Abgeschlossen von: chef");
  });

  it("lists each ETB entry with number, Berlin time, author, type, Von/An/Weg and text", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          journal: [
            entry({
              number: "R 3",
              sender: "ELW",
              recipient: "Leitstelle",
              channel: "Funk",
              text: "Lagemeldung abgesetzt",
            }),
          ],
        }),
        GENERATED,
      ),
    );

    expect(text).toContain("#R 3");
    expect(text).toContain("30.11.2026, 09:00:00 · anna · manuell");
    expect(text).toContain("Von ELW an Leitstelle · Weg: Funk");
    expect(text).toContain("Lagemeldung abgesetzt");
  });

  it("names when an entry written offline was recorded beside when it arrived", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          journal: [entry({ recordedAt: at("2026-11-30T07:32:00Z") })],
        }),
        GENERATED,
      ),
    );

    expect(text).toContain(
      "30.11.2026, 09:00:00 · anna · manuell · offline erfasst 30.11.2026, 08:32:00",
    );
  });

  it("marks an entry that arrived only after the close", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          journal: [
            entry({
              recordedAt: at("2026-11-30T07:32:00Z"),
              afterClose: true,
            }),
          ],
        }),
        GENERATED,
      ),
    );

    expect(text).toContain(
      "offline erfasst 30.11.2026, 08:32:00 · nach Abschluss nachgetragen",
    );
  });

  it("keeps earlier versions and annulments visible, with who and when", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          journal: [
            entry({
              text: "Zwei Verletzte",
              editedAt: at("2026-11-30T08:10:00Z"),
              revisions: [
                {
                  text: "Ein Verletzter",
                  author: "bernd",
                  createdAt: at("2026-11-30T08:00:00Z"),
                  sender: null,
                  recipient: null,
                  channel: null,
                },
              ],
            }),
            entry({
              number: "2",
              state: "annulliert",
              text: "Irrtum",
              annulledAt: at("2026-11-30T08:20:00Z"),
              annulledBy: "carla",
            }),
            entry({ number: "3", state: "annulliert", text: "Alt annulliert" }),
          ],
        }),
        GENERATED,
      ),
    );

    expect(text).toContain(
      "Ein Verletzter (Fassung vom 30.11.2026, 09:00:00, bernd)",
    );
    expect(text).toContain("Zwei Verletzte korrigiert 30.11.2026, 09:10:00");
    expect(text).toMatch(/#2 .*ANNULLIERT Irrtum/);
    expect(text).toContain("Irrtum annulliert 30.11.2026, 09:20:00, carla");
    expect(text).toMatch(/#3 .*ANNULLIERT Alt annulliert(?! annulliert)/);
  });

  it("gives every Einsatz of a Rahmeneinsatz its own part with head and ETB", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          incidents: [
            {
              label: "E 3",
              title: "Läufer km 23",
              keyword: "RD 1",
              address: "Marktplatz 1, 71711 Steinheim (///wort.wort.wort)",
              reporter: "Streckenposten",
              section: "Nord",
              reportedAt: at("2026-11-30T09:00:00Z"),
              openedAt: at("2026-11-30T09:01:00Z"),
              openedBy: "anna",
              closedAt: at("2026-11-30T09:30:00Z"),
              closedBy: "anna",
              journal: [entry({ text: "Patient übergeben" })],
            },
          ],
        }),
        GENERATED,
      ),
    );

    expect(text).toContain("E 3 Läufer km 23");
    expect(text).toContain("Stichwort: RD 1");
    expect(text).toContain(
      "Ort: Marktplatz 1, 71711 Steinheim (///wort.wort.wort)",
    );
    expect(text).toContain("Melder: Streckenposten");
    expect(text).toContain("Abschnitt: Nord");
    expect(text).toContain("Eröffnet: 30.11.2026, 10:01:00 von anna");
    expect(text).toContain("Einsatztagebuch E 3");
    expect(text).toContain("Patient übergeben");
  });

  it("lists each Bereitstellungsraum with arrival and departure of its vehicles", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          stagingRooms: [
            {
              name: "BR Nord",
              stays: [
                {
                  callSign: "Florian Steinheim 1/44",
                  vehicleType: "LF 20",
                  organizationalUnitName: "FF Steinheim",
                  crew: { leaders: 1, subLeaders: 1, crew: 7 },
                  foreign: true,
                  arrivedAt: at("2026-11-30T09:00:00Z"),
                  acceptedBy: "anna",
                  contactName: "Gruppenführer Maier",
                  contactPhone: "0170 1234567",
                  note: "Pumpe defekt",
                  departedAt: at("2026-11-30T10:15:00Z"),
                  departure: "an Einsatz 3",
                },
                {
                  callSign: "Florian Murr 2/11",
                  vehicleType: "MTF",
                  organizationalUnitName: null,
                  crew: { leaders: 0, subLeaders: 0, crew: 5 },
                  foreign: false,
                  arrivedAt: at("2026-11-30T09:30:00Z"),
                  acceptedBy: "anna",
                  contactName: null,
                  contactPhone: null,
                  note: null,
                  departedAt: null,
                  departure: null,
                },
              ],
            },
            { name: "BR Süd", stays: [] },
          ],
        }),
        GENERATED,
      ),
    );

    expect(text).toContain("Bereitstellungsräume");
    expect(text).toContain(
      "Florian Steinheim 1/44 · LF 20 · FF Steinheim · 1/1/7/9 · Fremdfahrzeug",
    );
    expect(text).toContain("Eingetroffen: 30.11.2026, 10:00:00 (anna)");
    expect(text).toContain(
      "Ansprechpartner: Gruppenführer Maier, 0170 1234567",
    );
    expect(text).toContain("Bemerkung: Pumpe defekt");
    expect(text).toContain("Abgang: 30.11.2026, 11:15:00 an Einsatz 3");
    expect(text).toContain("Florian Murr 2/11 · MTF · 0/0/5/5");
    expect(text).toContain("Abgang: bei Abschluss noch im Raum");
    expect(text).toContain("BR Süd");
    expect(text).toContain("Keine Fahrzeuge.");
  });

  it("leaves the Bereitstellungsräume out when there are none", async () => {
    const text = await textOf(await renderArchivePdf(content(), GENERATED));
    expect(text).not.toContain("Bereitstellungsräume");
  });

  it("lists each UHS with its patients in all and per Bereich places and highest occupancy", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          uhs: [
            {
              name: "UHS Nord",
              patients: 12,
              sections: [
                { name: "Sichtung", places: null, highest: 3, retired: false },
                {
                  name: "Behandlung liegend",
                  places: 4,
                  highest: 4,
                  retired: false,
                },
                { name: "Zelt 2", places: 2, highest: 1, retired: true },
              ],
            },
          ],
        }),
        GENERATED,
      ),
    );
    expect(text).toContain("Unfallhilfsstellen");
    expect(text).toContain("UHS Nord");
    expect(text).toContain("Patienten gesamt: 12");
    expect(text).toContain("Sichtung · ohne feste Plätze · höchste Belegung 3");
    expect(text).toContain(
      "Behandlung liegend · 4 Plätze · höchste Belegung 4",
    );
    expect(text).toContain(
      "Zelt 2 (stillgelegt) · 2 Plätze · höchste Belegung 1",
    );
  });

  it("leaves the Unfallhilfsstellen out when there are none", async () => {
    const text = await textOf(await renderArchivePdf(content(), GENERATED));
    expect(text).not.toContain("Unfallhilfsstellen");
  });

  it("lists every Einteilung with Stelle, Funktion and time", async () => {
    const text = await textOf(
      await renderArchivePdf(
        content({
          assignments: [
            {
              displayName: "Lea Lang (STM)",
              place: "RK 83/1",
              function: "Fahrzeugführer",
              strength: "UF",
              startedAt: at("2026-11-30T07:10:00Z"),
              startedBy: "chef",
              endedAt: at("2026-11-30T12:00:00Z"),
              endedBy: "anna",
            },
            {
              displayName: "Vico Vogelgesang (STM)",
              place: "UHS Markt",
              function: "UHS-Helfer",
              strength: "E",
              startedAt: at("2026-11-30T07:15:00Z"),
              startedBy: "chef",
              endedAt: null,
              endedBy: null,
            },
          ],
        }),
        GENERATED,
      ),
    );
    expect(text).toContain("Einteilung");
    expect(text).toContain("Lea Lang (STM) · RK 83/1 · Fahrzeugführer (UF)");
    expect(text).toContain("(anna)");
    expect(text).toContain("bis zum Abschluss");
  });

  it("shows each Fahrzeugspur with colour, first and last position and distance", async () => {
    const pages = await pagesOf(
      await renderArchivePdf(
        content({
          tracks: [
            {
              mapSymbolId: "a",
              traccarDeviceId: 7,
              label: "RK 83/1",
              points: [
                { lat: 48.9, lng: 9.2, at: at("2026-11-30T08:00:00Z") },
                { lat: 48.91, lng: 9.2, at: at("2026-11-30T08:10:00Z") },
              ],
            },
            {
              mapSymbolId: "b",
              traccarDeviceId: 8,
              label: "Florian Remseck 1/83-1",
              points: [
                { lat: 48.95, lng: 9.25, at: at("2026-11-30T09:00:00Z") },
              ],
            },
          ],
        }),
        GENERATED,
      ),
    );
    const page = pages.find((p) => p.includes("Fahrzeugbewegungen")) ?? "";

    expect(page).toContain("RK 83/1");
    expect(page).toContain("30.11.2026, 09:00:00 48.90000, 9.20000");
    expect(page).toContain("30.11.2026, 09:10:00 48.91000, 9.20000");
    expect(page).toContain("1,1 km");
    expect(page).toContain("Florian Remseck 1/83-1");
    expect(page).toContain("Traccar-Gerät 8");
    expect(page).toMatch(/Maßstab|\d+ (m|km)/);
  });

  it("leaves the Fahrzeugbewegungen out when there are none", async () => {
    const text = await textOf(await renderArchivePdf(content(), GENERATED));
    expect(text).not.toContain("Fahrzeugbewegungen");
  });

  it("ends with the technisches Einsatzprotokoll", async () => {
    const pages = await pagesOf(await renderArchivePdf(content(), GENERATED));

    expect(pages.at(-1)).toContain("Technisches Einsatzprotokoll");
    expect(pages.at(-1)).toContain(
      "30.11.2026, 08:05:00 chef Fahrzeug „Rotkreuz Steinheim 83-1“ eingesetzt",
    );
  });

  it("numbers every page and names when the archive was made", async () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      entry({ number: String(i + 1) }),
    );
    const pages = await pagesOf(
      await renderArchivePdf(content({ journal: many }), GENERATED),
    );

    expect(pages.length).toBeGreaterThan(2);
    pages.forEach((page, i) => {
      expect(page).toContain(`Seite ${i + 1} von ${pages.length}`);
      expect(page).toContain("Archiv erzeugt 30.11.2026, 19:45:00");
    });
  });

  it("says so when an ETB is empty", async () => {
    const text = await textOf(
      await renderArchivePdf(content({ journal: [], log: [] }), GENERATED),
    );
    expect(text).toContain("Keine Einträge.");
  });
});

describe("renderArchivePdf as an interim state", () => {
  const interim = () =>
    renderArchivePdf(
      content({ closedAt: null, closedBy: null, log: [] }),
      GENERATED,
      {
        interim: true,
      },
    );

  it("says on every page that it is an interim state of a running ETB, not the archive", async () => {
    const pages = await pagesOf(await interim());

    expect(pages[0]).toContain("Einsatzdokumentation – Zwischenstand");
    expect(pages[0]).toContain("Stand: 30.11.2026, 19:45:00");
    for (const page of pages) {
      expect(page).toContain(
        "Zwischenstand vom 30.11.2026, 19:45:00, nicht das Archiv",
      );
      expect(page).not.toContain("Archiv erzeugt");
    }
  });

  it("holds the ETB but leaves out the technisches Einsatzprotokoll", async () => {
    const text = await textOf(await interim());

    expect(text).toContain("Lage erkundet");
    expect(text).not.toContain("Technisches Einsatzprotokoll");
  });
});

describe("archiveTime", () => {
  it("shows the Berlin clock to the second, also in summer time", () => {
    expect(archiveTime(at("2026-07-01T10:00:05Z"))).toBe(
      "01.07.2026, 12:00:05",
    );
  });
});
