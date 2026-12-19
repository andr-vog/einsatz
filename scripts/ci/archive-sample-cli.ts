import { writeFile } from "node:fs/promises";
import type {
  ArchiveContent,
  ArchiveEntry,
} from "@/server/archive/archive-content";
import { renderArchivePdf } from "@/server/archive/archive-pdf";

/**
 * `npm run ci:archive-sample -- <datei.pdf>`: setzt ein Beispiel-Archiv mit
 * allem, was im Archiv vorkommen kann (Fassungen, Annullierung, Von/An/Weg,
 * Einsätze, mehrere Seiten), damit die CI es mit veraPDF auf PDF/A prüft.
 */
async function main() {
  const target = process.argv[2];
  if (!target) {
    console.error("Aufruf: npm run ci:archive-sample -- <datei.pdf>");
    process.exit(1);
  }
  const start = Date.parse("2026-11-30T07:00:00Z");
  const at = (minutes: number) => new Date(start + minutes * 60_000);
  const entry = (
    n: number,
    over: Partial<ArchiveEntry> = {},
  ): ArchiveEntry => ({
    number: String(n),
    createdAt: at(n),
    type: "manuell",
    state: "gueltig",
    author: "anna",
    text: `Lagemeldung ${n}: Einsatzabschnitt Nord ruhig, keine Veränderung – äöüß € „Zitat“`,
    sender: n % 3 === 0 ? "ELW 1" : null,
    recipient: n % 3 === 0 ? "Leitstelle" : null,
    channel: n % 3 === 0 ? "Funk" : null,
    editedAt: null,
    annulledAt: null,
    annulledBy: null,
    revisions: [],
    recordedAt: n % 7 === 0 ? at(n - 5) : null,
    afterClose: false,
    ...over,
  });
  const content: ArchiveContent = {
    number: "2026-014",
    name: "Stadtlauf Steinheim",
    description: "Sanitätsdienst mit Einsatzeinheit Nord",
    kind: "frame",
    startedAt: at(0),
    closedAt: at(600),
    closedBy: "chef",
    journal: [
      entry(1, {
        editedAt: at(5),
        revisions: [
          {
            text: "Ein Verletzter",
            author: "bernd",
            createdAt: at(1),
            sender: null,
            recipient: null,
            channel: null,
          },
        ],
      }),
      entry(2, {
        state: "annulliert",
        text: "Irrtum",
        annulledAt: at(8),
        annulledBy: "bernd",
      }),
      ...Array.from({ length: 90 }, (_, i) => entry(i + 3)),
    ],
    incidents: [
      {
        label: "E 1",
        title: "Läufer km 23",
        keyword: "RD 1",
        address: "Marktplatz 1, 71711 Steinheim (///wort.wort.wort)",
        reporter: "Streckenposten 4",
        section: "Nord",
        reportedAt: at(60),
        openedAt: at(61),
        openedBy: "anna",
        closedAt: at(90),
        closedBy: "anna",
        journal: [entry(1, { text: "Patient an RTW übergeben" })],
      },
    ],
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
            arrivedAt: at(30),
            acceptedBy: "anna",
            contactName: "Gruppenführer Maier",
            contactPhone: "0170 1234567",
            note: "Pumpe defekt",
            departedAt: at(65),
            departure: "an Einsatz 1",
          },
        ],
      },
      { name: "BR Süd", stays: [] },
    ],
    uhs: [
      {
        name: "UHS Nord",
        patients: 14,
        sections: [
          { name: "Sichtung", places: null, highest: 3, retired: false },
          { name: "Behandlung liegend", places: 4, highest: 4, retired: false },
          { name: "Behandlung sitzend", places: 6, highest: 5, retired: false },
        ],
      },
    ],
    tracks: ["Rotkreuz Steinheim 83-1", "Florian Steinheim 1/44"].map(
      (label, n) => ({
        mapSymbolId: `symbol-${n}`,
        traccarDeviceId: n + 7,
        label,
        points: Array.from({ length: 50 }, (_, i) => ({
          lat: 48.96 + n * 0.01 + 0.001 * Math.sin(i / 5),
          lng: 9.27 + i * 0.001,
          at: at(i * 2),
        })),
      }),
    ),
    assignments: [
      {
        displayName: "Lea Lang (STM)",
        place: "Rotkreuz Steinheim 83-1",
        function: "Fahrzeugführer",
        strength: "UF",
        startedAt: at(5),
        startedBy: "anna",
        endedAt: null,
        endedBy: null,
      },
    ],
    log: Array.from({ length: 30 }, (_, i) => ({
      occurredAt: at(i * 10),
      actor: i % 2 ? "anna" : null,
      text: `Fahrzeug „Rotkreuz Steinheim 83-${i}“ Status 2`,
    })),
  };
  await writeFile(target, await renderArchivePdf(content, at(601)));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
