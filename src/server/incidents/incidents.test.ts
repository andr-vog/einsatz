import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  insertFrameOperation,
  NO_INCIDENTS_WHILE_PLANNED,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { listEntries, listIncidentEntries } from "@/server/journal/journal";
import {
  createMapSymbol,
  listMapSymbols,
} from "@/server/mapsymbols/map-symbols";
import { createSection } from "@/server/sections/sections";
import { ValidationError } from "@/server/validation";
import { berlinTimeOfDay } from "@/strength/strength";
import { freshDb } from "@/test/db";
import {
  addIncidentEntry,
  closeIncident,
  createIncident,
  getIncident,
  INCIDENT_SITE_COMPOSITION,
  listIncidents,
  listSymbolIncidents,
  reopenIncident,
  updateIncident,
} from "./incidents";

async function setUp(db: Db) {
  const op = await insertFrameOperation(db, {
    name: "Marathon",
    description: null,
  });
  return op.id;
}

const create = (
  db: Db,
  frameOperationId: string,
  input: Partial<Parameters<typeof createIncident>[1]> = {},
) =>
  createIncident(db, {
    frameOperationId,
    title: "Verletzter Läufer km 23",
    actor: "anna",
    ...input,
  });

const logTexts = async (db: Db, op: string) =>
  (await listLogEntries(db, op)).map((e) => [e.kind, e.text, e.actor]);

describe("createIncident", () => {
  it("numbers the Einsätze per Rahmeneinsatz from 1", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);

    const a = await create(db, op);
    const b = await create(db, op, { title: "Kreislauf km 30" });
    const c = await create(db, other);

    expect([a.number, b.number, c.number]).toEqual([1, 2, 1]);
  });

  it("stores the trimmed details, open, reported at creation unless told otherwise", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    const incident = await create(db, op, {
      title: "  Verletzter Läufer km 23 ",
      keyword: " RD 1 ",
      address: " Hauptstraße 23 ",
      reporter: " Streckenposten 5 ",
    });

    expect(incident).toMatchObject({
      frameOperationId: op,
      number: 1,
      title: "Verletzter Läufer km 23",
      keyword: "RD 1",
      address: "Hauptstraße 23",
      reporter: "Streckenposten 5",
      mapSymbolId: null,
      openedBy: "anna",
      closedAt: null,
      closedBy: null,
      status: "open",
    });
    expect(incident.reportedAt.getTime()).toBe(incident.openedAt.getTime());
    expect(await getIncident(db, incident.id)).toEqual(incident);
  });

  it("stores blank optional details as absent", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    const incident = await create(db, op, {
      keyword: " ",
      address: "",
      reporter: null,
    });

    expect(incident).toMatchObject({
      keyword: null,
      address: null,
      reporter: null,
    });
  });

  it("refuses a blank title and writes nothing", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    await expect(create(db, op, { title: "  " })).rejects.toThrow(
      "Die Bezeichnung darf nicht leer sein.",
    );
    expect(await listIncidents(db, op)).toEqual([]);
    expect(await listEntries(db, op)).toEqual([]);
  });

  it("keeps an earlier reporting time (Nachtragung) but none in the future", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const earlier = new Date(Date.now() - 20 * 60_000);

    const incident = await create(db, op, { reportedAt: earlier });
    expect(incident.reportedAt.getTime()).toBe(earlier.getTime());

    await expect(
      create(db, op, { reportedAt: new Date(Date.now() + 10 * 60_000) }),
    ).rejects.toThrow("Der Meldezeitpunkt liegt in der Zukunft.");
  });

  it("writes only the opening into the ETB of the Rahmeneinsatz, and the technical log", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    await create(db, op, {
      keyword: "RD 1",
      address: "Hauptstraße 23",
      reporter: "Streckenposten 5",
    });

    const entries = await listEntries(db, op);
    expect(entries.map((e) => [e.type, e.text, e.author])).toEqual([
      [
        "einsatz-eröffnet",
        "Einsatz 1 eröffnet: Verletzter Läufer km 23 – Stichwort RD 1 – Ort: Hauptstraße 23 – Melder: Streckenposten 5",
        "anna",
      ],
    ]);
    expect(await logTexts(db, op)).toEqual([
      ["einsatz-eröffnet", entries[0].text, "anna"],
    ]);
  });

  it("names a deviating reporting time in the opening", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    const reportedAt = new Date(Date.now() - 60 * 60_000);
    await create(db, op, { reportedAt });

    expect((await listEntries(db, op))[0].text).toBe(
      `Einsatz 1 eröffnet: Verletzter Läufer km 23 – gemeldet ${berlinTimeOfDay(reportedAt)}`,
    );
  });

  it("makes the free text the first entry of the Einsatz's own ETB", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    const incident = await create(db, op, {
      freeText: "Läufer gestürzt, ansprechbar",
    });

    expect(
      (await listIncidentEntries(db, incident.id)).map((e) => [
        e.number,
        e.type,
        e.text,
        e.author,
      ]),
    ).toEqual([[1, "manuell", "Läufer gestürzt, ansprechbar", "anna"]]);
    expect(await listEntries(db, op)).toHaveLength(1);
  });

  it("places an Einsatzstelle on the map when given a position", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await create(db, op);

    const incident = await create(db, op, {
      site: { lat: 53.55, lng: 10.0 },
    });

    const symbols = await listMapSymbols(db, op);
    expect(symbols).toEqual([
      expect.objectContaining({
        id: incident.mapSymbolId,
        lat: 53.55,
        lng: 10.0,
        composition: { ...INCIDENT_SITE_COMPOSITION, text: "E 2" },
      }),
    ]);
  });

  it("takes an existing Kartenzeichen of the Rahmeneinsatz as Einsatzstelle", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const symbol = await createMapSymbol(db, {
      frameOperationId: op,
      composition: { text: "UHSt 3" },
      lat: 1,
      lng: 2,
    });

    const incident = await create(db, op, {
      site: { mapSymbolId: symbol.id },
    });

    expect(incident.mapSymbolId).toBe(symbol.id);
    expect(await listMapSymbols(db, op)).toHaveLength(1);
  });

  it("refuses a Kartenzeichen of another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    const foreign = await createMapSymbol(db, {
      frameOperationId: other,
      composition: {},
      lat: 1,
      lng: 2,
    });

    await expect(
      create(db, op, { site: { mapSymbolId: foreign.id } }),
    ).rejects.toThrow("Kartenzeichen nicht gefunden.");
    expect(await listIncidents(db, op)).toEqual([]);
  });

  it("refuses a Kartenzeichen that is the Einsatzstelle of another open Einsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const first = await create(db, op, { site: { lat: 1, lng: 2 } });

    await expect(
      create(db, op, { site: { mapSymbolId: first.mapSymbolId as string } }),
    ).rejects.toThrow(
      "Dieses Kartenzeichen ist schon die Einsatzstelle von Einsatz 1.",
    );
  });

  it.each([
    ["a text", "Mitte"],
    ["a number", 7],
    ["an empty object", {}],
    [
      "both kinds at once",
      { lat: 1, lng: 2, mapSymbolId: crypto.randomUUID() },
    ],
    ["coordinates as text", { lat: "1", lng: "2" }],
    ["an array", [1, 2]],
  ])("refuses %s as Einsatzstelle and writes nothing", async (_, site) => {
    const db = await freshDb();
    const op = await setUp(db);

    await expect(create(db, op, { site: site as never })).rejects.toThrow(
      new ValidationError("Ungültige Einsatzstelle."),
    );
    expect(await listIncidents(db, op)).toEqual([]);
    expect(await listMapSymbols(db, op)).toEqual([]);
  });

  it.each([
    ["a number", 7],
    ["an object", { text: "x" }],
  ])("refuses %s as free text", async (_, freeText) => {
    const db = await freshDb();
    const op = await setUp(db);

    await expect(
      create(db, op, { freeText: freeText as never }),
    ).rejects.toThrow(new ValidationError("Ungültiger Freitext."));
    expect(await listIncidents(db, op)).toEqual([]);
  });

  it("puts the Einsatz into an Abschnitt of the Rahmeneinsatz and names it in the opening", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const nord = await createSection(db, {
      frameOperationId: op,
      name: "Nord",
      actor: "anna",
    });

    const incident = await create(db, op, { sectionId: nord.id });

    expect(incident.sectionId).toBe(nord.id);
    expect((await listEntries(db, op)).at(-1)?.text).toBe(
      "Einsatz 1 eröffnet: Verletzter Läufer km 23 – Abschnitt Nord",
    );
    expect((await create(db, op)).sectionId).toBeNull();
  });

  it("refuses an Abschnitt of another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    const foreign = await createSection(db, {
      frameOperationId: other,
      name: "Nord",
      actor: "anna",
    });

    await expect(create(db, op, { sectionId: foreign.id })).rejects.toThrow(
      new ValidationError("Abschnitt nicht gefunden."),
    );
    await expect(create(db, op, { sectionId: "kein-uuid" })).rejects.toThrow(
      ValidationError,
    );
    expect(await listIncidents(db, op)).toEqual([]);
  });

  it("refuses a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await setFrameOperationStatus(db, op, "closed");

    await expect(create(db, op)).rejects.toThrow(
      "Der Rahmeneinsatz ist abgeschlossen.",
    );
  });

  it("gives concurrent Einsätze distinct numbers", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    const created = await Promise.all(
      Array.from({ length: 5 }, () => create(db, op)),
    );

    expect(created.map((i) => i.number).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("updateIncident", () => {
  it("changes the details and logs each change technically, not in the ETB", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op, { keyword: "RD 1" });

    const updated = await updateIncident(db, {
      id: incident.id,
      title: "Verletzter Läufer km 24",
      keyword: "RD 2",
      address: "Hauptstraße 30",
      reporter: null,
      reportedAt: incident.reportedAt,
      actor: "bernd",
    });

    expect(updated).toMatchObject({
      title: "Verletzter Läufer km 24",
      keyword: "RD 2",
      address: "Hauptstraße 30",
    });
    expect(await listEntries(db, op)).toHaveLength(1);
    expect((await logTexts(db, op)).at(-1)).toEqual([
      "einsatz-geändert",
      "Einsatz 1 geändert: Bezeichnung „Verletzter Läufer km 23“ → „Verletzter Läufer km 24“; Stichwort „RD 1“ → „RD 2“; Ort „–“ → „Hauptstraße 30“",
      "bernd",
    ]);
  });

  it("moves the Einsatzstelle to another Kartenzeichen or drops it", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op, { site: { lat: 1, lng: 2 } });
    const uhst = await createMapSymbol(db, {
      frameOperationId: op,
      composition: { text: "UHSt 3" },
      lat: 3,
      lng: 4,
    });
    const details = {
      id: incident.id,
      title: incident.title,
      keyword: null,
      address: null,
      reporter: null,
      reportedAt: incident.reportedAt,
      actor: "bernd",
    };

    const moved = await updateIncident(db, {
      ...details,
      mapSymbolId: uhst.id,
    });
    expect(moved.mapSymbolId).toBe(uhst.id);
    const dropped = await updateIncident(db, { ...details, mapSymbolId: null });
    expect(dropped.mapSymbolId).toBeNull();

    expect((await logTexts(db, op)).slice(-3).map((l) => l[1])).toEqual([
      "Einsatz 1 geändert: Einsatzstelle „E 1“ → „UHSt 3“",
      "Selbst angelegte Einsatzstelle „E 1“ von Einsatz 1 entfernt",
      "Einsatz 1 geändert: Einsatzstelle „UHSt 3“ → „–“",
    ]);
  });

  describe("a new position of the Einsatzstelle", () => {
    const HERE = { lat: 53.55108, lng: 9.993684 };

    it("moves its own Einsatzstelle there and logs it", async () => {
      const db = await freshDb();
      const op = await setUp(db);
      const incident = await create(db, op, { site: { lat: 1, lng: 2 } });

      const updated = await updateIncident(db, {
        id: incident.id,
        sitePosition: HERE,
        actor: "bernd",
      });

      expect(updated).toMatchObject({
        mapSymbolId: incident.mapSymbolId,
        ownsSite: true,
      });
      expect(await listMapSymbols(db, op)).toMatchObject([
        { id: incident.mapSymbolId, ...HERE },
      ]);
      expect((await logTexts(db, op)).at(-1)).toEqual([
        "einsatz-geändert",
        "Einsatz 1 geändert: Einsatzstelle verschoben nach 53.55108, 9.99368",
        "bernd",
      ]);
    });

    it.each([
      ["no Einsatzstelle", false],
      ["a chosen Kartenzeichen", true],
    ])(
      "puts a new own Einsatzstelle there for an Einsatz with %s",
      async (_, chosen) => {
        const db = await freshDb();
        const op = await setUp(db);
        const uhst = await createMapSymbol(db, {
          frameOperationId: op,
          composition: { text: "UHSt 3" },
          lat: 3,
          lng: 4,
        });
        const incident = await create(db, op, {
          site: chosen ? { mapSymbolId: uhst.id } : null,
        });

        const updated = await updateIncident(db, {
          id: incident.id,
          sitePosition: HERE,
          actor: "bernd",
        });

        expect(updated.ownsSite).toBe(true);
        const symbols = await listMapSymbols(db, op);
        expect(symbols).toHaveLength(2);
        expect(symbols.find((s) => s.id === updated.mapSymbolId)).toMatchObject(
          {
            ...HERE,
            composition: { text: "E 1" },
          },
        );
        expect((await logTexts(db, op)).at(-1)?.[1]).toBe(
          `Einsatz 1 geändert: Einsatzstelle „${chosen ? "UHSt 3" : "–"}“ → „E 1“`,
        );
      },
    );

    it("refuses to move its own Einsatzstelle while it follows a Traccar device", async () => {
      const db = await freshDb();
      const op = await setUp(db);
      const incident = await create(db, op, { site: { lat: 1, lng: 2 } });
      await db.query(
        "UPDATE map_symbols SET traccar_device_id = 7 WHERE id = $1",
        [incident.mapSymbolId],
      );

      await expect(
        updateIncident(db, {
          id: incident.id,
          sitePosition: HERE,
          actor: "bernd",
        }),
      ).rejects.toThrow(
        "Die Einsatzstelle folgt einem Traccar-Gerät; ihre Position kommt von dort.",
      );
      expect(await listMapSymbols(db, op)).toMatchObject([{ lat: 1, lng: 2 }]);
    });

    it.each<[string, unknown]>([
      ["a latitude beyond 90°", { lat: 91, lng: 0 }],
      ["text", { lat: "53", lng: "9" }],
      ["a Kartenzeichen as well", "both"],
    ])("refuses %s and changes nothing", async (_, position) => {
      const db = await freshDb();
      const op = await setUp(db);
      const incident = await create(db, op, { site: { lat: 1, lng: 2 } });
      const call =
        position === "both"
          ? updateIncident(db, {
              id: incident.id,
              sitePosition: HERE,
              mapSymbolId: null,
              actor: "bernd",
            })
          : updateIncident(db, {
              id: incident.id,
              sitePosition: position as never,
              actor: "bernd",
            });
      await expect(call).rejects.toBeInstanceOf(ValidationError);
      expect(await listMapSymbols(db, op)).toMatchObject([{ lat: 1, lng: 2 }]);
    });
  });

  describe("its own Einsatzstelle", () => {
    async function withOwnSite(db: Db) {
      const op = await setUp(db);
      const incident = await create(db, op, { site: { lat: 1, lng: 2 } });
      const uhst = await createMapSymbol(db, {
        frameOperationId: op,
        composition: { text: "UHSt 3" },
        lat: 3,
        lng: 4,
      });
      const details = {
        id: incident.id,
        title: incident.title,
        actor: "bernd",
      };
      return { op, incident, uhst, details };
    }

    it.each([
      ["another Kartenzeichen", true],
      ["none", false],
    ])(
      "is removed from the map when the site becomes %s, and logged",
      async (_, toOther) => {
        const db = await freshDb();
        const { op, incident, uhst, details } = await withOwnSite(db);

        await updateIncident(db, {
          ...details,
          mapSymbolId: toOther ? uhst.id : null,
        });

        expect((await listMapSymbols(db, op)).map((s) => s.id)).toEqual([
          uhst.id,
        ]);
        expect((await logTexts(db, op)).at(-1)).toEqual([
          "einsatz-geändert",
          "Selbst angelegte Einsatzstelle „E 1“ von Einsatz 1 entfernt",
          "bernd",
        ]);
        expect(
          (await listMapSymbols(db, op)).some(
            (s) => s.id === incident.mapSymbolId,
          ),
        ).toBe(false);
      },
    );

    it("stays when only the details change", async () => {
      const db = await freshDb();
      const { op, details } = await withOwnSite(db);

      await updateIncident(db, { ...details, keyword: "RD 2" });

      expect(await listMapSymbols(db, op)).toHaveLength(2);
    });

    it("is no Kartenzeichen of someone else: a chosen one stays when the site changes", async () => {
      const db = await freshDb();
      const op = await setUp(db);
      const uhst = await createMapSymbol(db, {
        frameOperationId: op,
        composition: { text: "UHSt 3" },
        lat: 3,
        lng: 4,
      });
      const incident = await create(db, op, { site: { mapSymbolId: uhst.id } });

      await updateIncident(db, {
        id: incident.id,
        title: incident.title,
        mapSymbolId: null,
        actor: "bernd",
      });

      expect((await listMapSymbols(db, op)).map((s) => s.id)).toEqual([
        uhst.id,
      ]);
    });

    it("following a Traccar device may only be removed by Führung and Admin", async () => {
      const db = await freshDb();
      const { op, incident, details } = await withOwnSite(db);
      await db.query(
        "UPDATE map_symbols SET traccar_device_id = 7 WHERE id = $1",
        [incident.mapSymbolId],
      );

      await expect(
        updateIncident(db, { ...details, mapSymbolId: null }),
      ).rejects.toThrow(
        "Ein Kartenzeichen mit Traccar-Gerät dürfen nur Führung und Admin löschen.",
      );
      expect((await getIncident(db, incident.id))?.mapSymbolId).toBe(
        incident.mapSymbolId,
      );

      await updateIncident(db, {
        ...details,
        mapSymbolId: null,
        mayReleaseTracker: true,
      });
      expect(await listMapSymbols(db, op)).toHaveLength(1);
    });
  });

  it("assigns, moves and releases the Abschnitt with an entry in the log", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const [nord, sued] = [
      await createSection(db, {
        frameOperationId: op,
        name: "Nord",
        actor: "a",
      }),
      await createSection(db, {
        frameOperationId: op,
        name: "Süd",
        actor: "a",
      }),
    ];
    const incident = await create(db, op);
    const details = {
      id: incident.id,
      title: incident.title,
      reportedAt: incident.reportedAt,
      actor: "bernd",
    };

    const assigned = await updateIncident(db, {
      ...details,
      sectionId: nord.id,
    });
    await updateIncident(db, { ...details, sectionId: sued.id });
    // Ohne Angabe bleibt der Abschnitt.
    expect((await updateIncident(db, details)).sectionId).toBe(sued.id);
    const released = await updateIncident(db, { ...details, sectionId: null });

    expect(assigned.sectionId).toBe(nord.id);
    expect(released.sectionId).toBeNull();
    expect(
      (await logTexts(db, op))
        .filter(([kind]) => kind === "einsatz-geändert")
        .map(([, text]) => text),
    ).toEqual([
      "Einsatz 1 geändert: Abschnitt „–“ → „Nord“",
      "Einsatz 1 geändert: Abschnitt „Nord“ → „Süd“",
      "Einsatz 1 geändert: Abschnitt „Süd“ → „–“",
    ]);
  });

  it("refuses an Abschnitt of another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    const foreign = await createSection(db, {
      frameOperationId: other,
      name: "Nord",
      actor: "anna",
    });
    const incident = await create(db, op);

    await expect(
      updateIncident(db, {
        id: incident.id,
        title: incident.title,
        sectionId: foreign.id,
        actor: "bernd",
      }),
    ).rejects.toThrow(new ValidationError("Abschnitt nicht gefunden."));
  });

  it("changes only the details it is given and keeps the others", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const nord = await createSection(db, {
      frameOperationId: op,
      name: "Nord",
      actor: "anna",
    });
    const incident = await create(db, op, {
      keyword: "RD 1",
      address: "Hauptstraße 23",
      reporter: "Posten 5",
      reportedAt: new Date(Date.now() - 3_600_000),
      sectionId: nord.id,
      site: { lat: 50, lng: 8 },
    });

    const updated = await updateIncident(db, {
      id: incident.id,
      keyword: "RD 2",
      actor: "bernd",
    });

    expect(updated).toMatchObject({
      title: incident.title,
      keyword: "RD 2",
      address: "Hauptstraße 23",
      reporter: "Posten 5",
      reportedAt: incident.reportedAt,
      sectionId: nord.id,
      mapSymbolId: incident.mapSymbolId,
    });
    expect((await logTexts(db, op)).at(-1)).toEqual([
      "einsatz-geändert",
      "Einsatz 1 geändert: Stichwort „RD 1“ → „RD 2“",
      "bernd",
    ]);
    await expect(
      updateIncident(db, { id: incident.id, title: " ", actor: "bernd" }),
    ).rejects.toThrow("Die Bezeichnung darf nicht leer sein.");
  });

  it("takes an empty Abschnitt or Einsatzstelle as none, and refuses one that is no ID", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const nord = await createSection(db, {
      frameOperationId: op,
      name: "Nord",
      actor: "anna",
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op,
      composition: { grundzeichen: "anlass" },
      lat: 50,
      lng: 8,
    });
    const incident = await create(db, op, {
      sectionId: nord.id,
      site: { mapSymbolId: symbol.id },
    });

    const released = await updateIncident(db, {
      id: incident.id,
      sectionId: "",
      mapSymbolId: "",
      actor: "bernd",
    });
    expect(released).toMatchObject({ sectionId: null, mapSymbolId: null });
    expect((await create(db, op, { sectionId: "" })).sectionId).toBeNull();

    for (const bad of [0, false, 7, {}]) {
      await expect(create(db, op, { sectionId: bad as never })).rejects.toThrow(
        new ValidationError("Ungültige ID."),
      );
      await expect(
        updateIncident(db, {
          id: incident.id,
          sectionId: bad as never,
          actor: "bernd",
        }),
      ).rejects.toThrow(new ValidationError("Ungültige ID."));
      await expect(
        updateIncident(db, {
          id: incident.id,
          mapSymbolId: bad as never,
          actor: "bernd",
        }),
      ).rejects.toThrow(new ValidationError("Ungültige ID."));
    }
  });

  it("logs nothing when nothing changes", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);

    await updateIncident(db, {
      id: incident.id,
      title: incident.title,
      keyword: null,
      address: null,
      reporter: null,
      reportedAt: incident.reportedAt,
      actor: "bernd",
    });

    expect(await logTexts(db, op)).toHaveLength(1);
  });

  it("refuses a closed Einsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);
    await closeIncident(db, { id: incident.id, actor: "anna" });

    await expect(
      updateIncident(db, {
        id: incident.id,
        title: "Neu",
        keyword: null,
        address: null,
        reporter: null,
        reportedAt: incident.reportedAt,
        actor: "anna",
      }),
    ).rejects.toThrow("Einsatz 1 ist abgeschlossen.");
  });
});

describe("closeIncident and reopenIncident", () => {
  it("closes an open Einsatz with an entry in the Rahmen-ETB and the log", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);

    const closed = await closeIncident(db, { id: incident.id, actor: "carla" });

    expect(closed).toMatchObject({ status: "closed", closedBy: "carla" });
    expect(closed.closedAt).toBeInstanceOf(Date);
    expect((await listEntries(db, op)).map((e) => [e.type, e.text])).toEqual([
      ["einsatz-eröffnet", "Einsatz 1 eröffnet: Verletzter Läufer km 23"],
      [
        "einsatz-abgeschlossen",
        "Einsatz 1 abgeschlossen: Verletzter Läufer km 23",
      ],
    ]);
    expect((await logTexts(db, op)).at(-1)).toEqual([
      "einsatz-abgeschlossen",
      "Einsatz 1 abgeschlossen: Verletzter Läufer km 23",
      "carla",
    ]);
  });

  it("refuses to close a closed Einsatz again", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);
    await closeIncident(db, { id: incident.id, actor: "carla" });

    await expect(
      closeIncident(db, { id: incident.id, actor: "carla" }),
    ).rejects.toThrow("Einsatz 1 ist abgeschlossen.");
    expect(await listEntries(db, op)).toHaveLength(2);
  });

  it("reopens a closed Einsatz with „Einsatz 1 wieder geöffnet“", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);
    await closeIncident(db, { id: incident.id, actor: "carla" });

    const reopened = await reopenIncident(db, {
      id: incident.id,
      actor: "chef",
    });

    expect(reopened).toMatchObject({
      status: "open",
      closedAt: null,
      closedBy: null,
    });
    expect((await listEntries(db, op)).at(-1)).toMatchObject({
      type: "einsatz-wieder-geöffnet",
      text: "Einsatz 1 wieder geöffnet: Verletzter Läufer km 23",
      author: "chef",
    });
    expect((await logTexts(db, op)).at(-1)).toEqual([
      "einsatz-wieder-geöffnet",
      "Einsatz 1 wieder geöffnet: Verletzter Läufer km 23",
      "chef",
    ]);
  });

  it("refuses to reopen an open Einsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);

    await expect(
      reopenIncident(db, { id: incident.id, actor: "chef" }),
    ).rejects.toThrow("Einsatz 1 ist nicht abgeschlossen.");
  });

  it("refuses an unknown Einsatz", async () => {
    const db = await freshDb();

    await expect(
      closeIncident(db, {
        id: "00000000-0000-4000-8000-000000000000",
        actor: "carla",
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("refuses changes once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);
    await setFrameOperationStatus(db, op, "closed");

    await expect(
      closeIncident(db, { id: incident.id, actor: "carla" }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });
});

describe("addIncidentEntry", () => {
  const content = {
    text: "RTW eingetroffen",
    sender: "RK 83/1",
    recipient: "EAL",
    channel: "Funk",
  };

  it("adds a manual entry with Von, An and Weg to the ETB of an open Einsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);

    await addIncidentEntry(db, {
      incidentId: incident.id,
      content,
      actor: "bernd",
    });

    expect(await listIncidentEntries(db, incident.id)).toEqual([
      expect.objectContaining({
        number: 1,
        type: "manuell",
        author: "bernd",
        ...content,
      }),
    ]);
    expect(await listEntries(db, op)).toHaveLength(1);
  });

  it("refuses a closed Einsatz and a blank text", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);

    await expect(
      addIncidentEntry(db, {
        incidentId: incident.id,
        content: { ...content, text: " " },
        actor: "bernd",
      }),
    ).rejects.toThrow("Der Text darf nicht leer sein.");
    await closeIncident(db, { id: incident.id, actor: "anna" });
    await expect(
      addIncidentEntry(db, {
        incidentId: incident.id,
        content,
        actor: "bernd",
      }),
    ).rejects.toThrow("Einsatz 1 ist abgeschlossen.");
    expect(await listIncidentEntries(db, incident.id)).toEqual([]);
  });

  it("takes an entry recorded offline before the Einsatz closed, marked as after the close", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op);
    const recordedAt = new Date(Date.now() - 60_000);
    await closeIncident(db, { id: incident.id, actor: "anna" });

    await addIncidentEntry(db, {
      incidentId: incident.id,
      content,
      actor: "bernd",
      client: { id: crypto.randomUUID(), recordedAt },
    });

    const entries = await listIncidentEntries(db, incident.id);
    expect(entries.at(-1)).toEqual(
      expect.objectContaining({ text: content.text, afterClose: true }),
    );
    await expect(
      addIncidentEntry(db, {
        incidentId: incident.id,
        content,
        actor: "bernd",
        client: { id: crypto.randomUUID(), recordedAt: new Date() },
      }),
    ).rejects.toThrow("Einsatz 1 ist abgeschlossen.");
  });
});

describe("listIncidents", () => {
  it("lists the Einsätze of one Rahmeneinsatz by number", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    await create(db, op, { title: "A" });
    await create(db, other, { title: "Fremd" });
    await create(db, op, { title: "B" });

    expect((await listIncidents(db, op)).map((i) => i.title)).toEqual([
      "A",
      "B",
    ]);
  });
});

describe("listSymbolIncidents", () => {
  it("names per Kartenzeichen its Einsatz with the call signs of the assigned vehicles", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const own = await create(db, op, { site: { lat: 1, lng: 2 } });
    const uhst = await createMapSymbol(db, {
      frameOperationId: op,
      composition: { text: "UHSt 3" },
      lat: 3,
      lng: 4,
    });
    await create(db, op, {
      title: "Kreislauf",
      site: { mapSymbolId: uhst.id },
    });
    for (const [callSign, frameOperationId] of [
      ["RK 85/1", op],
      ["RK 83/1", op],
    ]) {
      const id = crypto.randomUUID();
      const vehicleId = crypto.randomUUID();
      await db.query(
        `INSERT INTO vehicles (id, call_sign, vehicle_type, default_leaders,
           default_sub_leaders, default_crew) VALUES ($1, $2, 'RTW', 0, 1, 1)`,
        [vehicleId, callSign],
      );
      await db.query(
        `INSERT INTO frame_operation_vehicles (id, frame_operation_id, vehicle_id,
           call_sign, vehicle_type, leaders, sub_leaders, crew, incident_id)
         VALUES ($1, $2, $3, $4, 'RTW', 0, 1, 1, $5)`,
        [id, frameOperationId, vehicleId, callSign, own.id],
      );
    }

    const map = await listSymbolIncidents(db, op);

    expect(map.get(own.mapSymbolId as string)).toEqual({
      number: 1,
      title: "Verletzter Läufer km 23",
      callSigns: ["RK 83/1", "RK 85/1"],
      assigned: true,
      closed: false,
      ownsSite: true,
      single: false,
    });
    expect(map.get(uhst.id)).toEqual({
      number: 2,
      title: "Kreislauf",
      callSigns: [],
      assigned: false,
      closed: false,
      ownsSite: false,
      single: false,
    });
  });

  it("prefers the open Einsatz of a Kartenzeichen, else names its last closed one", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const first = await create(db, op, {
      title: "Erster",
      site: { lat: 1, lng: 2 },
    });
    const symbol = first.mapSymbolId as string;
    await closeIncident(db, { id: first.id, actor: "anna" });

    expect((await listSymbolIncidents(db, op)).get(symbol)).toMatchObject({
      number: 1,
      closed: true,
      ownsSite: true,
    });

    await create(db, op, { title: "Zweiter", site: { mapSymbolId: symbol } });
    expect((await listSymbolIncidents(db, op)).get(symbol)).toMatchObject({
      number: 2,
      closed: false,
      ownsSite: false,
    });
  });

  it("no longer counts a moved Einsatzstelle as the Einsatz's own", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const incident = await create(db, op, { site: { lat: 1, lng: 2 } });
    const created = incident.mapSymbolId as string;
    await updateIncident(db, {
      id: incident.id,
      title: incident.title,
      mapSymbolId: null,
      actor: "anna",
    });

    expect((await listSymbolIncidents(db, op)).has(created)).toBe(false);
  });
});

describe("the incidents table", () => {
  it("refuses an Abschnitt of another Rahmeneinsatz even in the database", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    const foreign = await createSection(db, {
      frameOperationId: other,
      name: "Nord",
      actor: "anna",
    });
    const incident = await create(db, op);

    await expect(
      db.query("UPDATE incidents SET section_id = $2 WHERE id = $1", [
        incident.id,
        foreign.id,
      ]),
    ).rejects.toThrow(/incidents_section_fkey/);
  });

  it("cannot be deleted from", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await create(db, op);

    await expect(db.query("DELETE FROM incidents")).rejects.toThrow(
      /nicht löschen/,
    );
  });
});

describe("Einsätze in a Rahmeneinsatz in Vorbereitung", () => {
  it("cannot be created, writing nothing", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

    await expect(
      create(db, op.id, { site: { lat: 50, lng: 8 } }),
    ).rejects.toThrow(new ValidationError(NO_INCIDENTS_WHILE_PLANNED));
    expect(await listIncidents(db, op.id)).toEqual([]);
    expect(await listMapSymbols(db, op.id)).toEqual([]);
    expect(await listEntries(db, op.id)).toEqual([]);
  });
});
