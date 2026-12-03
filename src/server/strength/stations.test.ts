import { describe, expect, it } from "vitest";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import {
  FRAME_OPERATION_CLOSED,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { createIncident } from "@/server/incidents/incidents";
import { listEntries } from "@/server/journal/journal";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createStation,
  linkStationSymbol,
  listStations,
  renameStation,
} from "./stations";

type TestDb = Awaited<ReturnType<typeof freshDb>>;

async function aFrameOperation(db: TestDb) {
  return insertFrameOperation(db, { name: "Cyclassics", description: null });
}

describe("createStation", () => {
  it("creates a Stelle with its name and lists it", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const created = await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 3",
      author: "anna",
    });

    expect(await listStations(db, op.id)).toEqual([
      {
        id: created.id,
        frameOperationId: op.id,
        name: "UHSt 3",
        kind: "stelle",
        mapSymbolId: null,
      },
    ]);
  });

  it("keeps the Art of a Stelle and names it in the ETB", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });

    expect((await listStations(db, op.id))[0].kind).toBe("bereitstellungsraum");
    expect((await listEntries(db, op.id))[0].text).toBe(
      "Stelle angelegt: BR Nord (Bereitstellungsraum)",
    );
  });

  it("rejects an unknown Art without writing anything", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    await expect(
      createStation(db, {
        frameOperationId: op.id,
        name: "BR Nord",
        kind: "zelt" as never,
        author: "anna",
      }),
    ).rejects.toThrow(new ValidationError("Ungültige Art der Stelle."));
    expect(await listStations(db, op.id)).toEqual([]);
  });

  it("records „Stelle angelegt: …“ in the ETB with its author", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 3",
      author: "anna",
    });

    expect(await listEntries(db, op.id)).toEqual([
      expect.objectContaining({
        text: "Stelle angelegt: UHSt 3",
        type: "stelle-angelegt",
        author: "anna",
      }),
    ]);
  });

  it("trims the name", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const created = await createStation(db, {
      frameOperationId: op.id,
      name: "  UHSt 3 \n",
      author: "anna",
    });

    expect(created.name).toBe("UHSt 3");
    const [entry] = await listEntries(db, op.id);
    expect(entry.text).toBe("Stelle angelegt: UHSt 3");
  });

  it.each(["", "   "])(
    "rejects the empty name %j without writing anything",
    async (name) => {
      const db = await freshDb();
      const op = await aFrameOperation(db);

      await expect(
        createStation(db, { frameOperationId: op.id, name, author: "anna" }),
      ).rejects.toThrow(
        new ValidationError("Der Name der Stelle darf nicht leer sein."),
      );
      expect(await listStations(db, op.id)).toEqual([]);
      expect(await listEntries(db, op.id)).toEqual([]);
    },
  );

  it("rejects a name that differs from an existing Stelle only in case", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 3",
      author: "anna",
    });

    await expect(
      createStation(db, {
        frameOperationId: op.id,
        name: "uhst 3",
        author: "anna",
      }),
    ).rejects.toThrow(
      new ValidationError("Eine Stelle mit diesem Namen gibt es schon."),
    );
    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
    ]);
    expect(await listEntries(db, op.id)).toHaveLength(1);
  });

  it("allows the same name in another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 3",
      author: "anna",
    });

    await createStation(db, {
      frameOperationId: other.id,
      name: "UHSt 3",
      author: "anna",
    });

    expect((await listStations(db, other.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
    ]);
  });

  it("lists the Stellen of a Rahmeneinsatz oldest first", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    for (const name of ["UHSt 3", "Ziel", "Start"]) {
      await createStation(db, {
        frameOperationId: op.id,
        name,
        author: "anna",
      });
    }

    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
      "Ziel",
      "Start",
    ]);
  });

  it("creates concurrent Stellen of one Rahmeneinsatz without deadlocking", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const names = Array.from({ length: 10 }, (_, i) => `UHSt ${i}`);

    await Promise.all(
      names.map((name) =>
        createStation(db, { frameOperationId: op.id, name, author: "anna" }),
      ),
    );

    expect(await listStations(db, op.id)).toHaveLength(10);
    expect(await listEntries(db, op.id)).toHaveLength(10);
  });

  it("refuses a Stelle once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await closeFrameOperation(db, op.id);

    await expect(
      createStation(db, {
        frameOperationId: op.id,
        name: "UHSt 3",
        author: "anna",
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));

    expect(await listStations(db, op.id)).toEqual([]);
  });
});

describe("renameStation", () => {
  async function aStation(db: TestDb, name = "UHSt 3") {
    const op = await aFrameOperation(db);
    const station = await createStation(db, {
      frameOperationId: op.id,
      name,
      author: "anna",
    });
    return { op, station };
  }

  it("renames the Stelle and records „Stelle umbenannt: alt → neu“", async () => {
    const db = await freshDb();
    const { op, station } = await aStation(db);

    const frameOperationId = await renameStation(db, {
      stationId: station.id,
      name: "  UHSt 3 Nord ",
      author: "bernd",
    });

    expect(frameOperationId).toBe(op.id);
    expect(await listStations(db, op.id)).toEqual([
      {
        id: station.id,
        frameOperationId: op.id,
        name: "UHSt 3 Nord",
        kind: "stelle",
        mapSymbolId: null,
      },
    ]);
    expect((await listEntries(db, op.id)).at(-1)).toMatchObject({
      text: "Stelle umbenannt: UHSt 3 → UHSt 3 Nord",
      type: "stelle-umbenannt",
      author: "bernd",
    });
  });
  it("allows a rename that only changes the case", async () => {
    const db = await freshDb();
    const { op, station } = await aStation(db, "UHSt 3");

    await renameStation(db, {
      stationId: station.id,
      name: "uhst 3",
      author: "bernd",
    });

    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "uhst 3",
    ]);
  });

  it("writes nothing when the name stays the same", async () => {
    const db = await freshDb();
    const { op, station } = await aStation(db, "UHSt 3");

    const frameOperationId = await renameStation(db, {
      stationId: station.id,
      name: " UHSt 3 ",
      author: "bernd",
    });

    expect(frameOperationId).toBe(op.id);
    expect(await listEntries(db, op.id)).toHaveLength(1);
  });

  it("records when the Stelle got its new name", async () => {
    const db = await freshDb();
    const { station } = await aStation(db, "UHSt 3");
    const createdNamedAt = await namedAt(db, station.id);

    await renameStation(db, {
      stationId: station.id,
      name: "Uhst 3",
      author: "bernd",
    });

    expect(await namedAt(db, station.id)).toBeGreaterThan(createdNamedAt);
  });

  it("keeps when the Stelle was named when the name stays the same", async () => {
    const db = await freshDb();
    const { station } = await aStation(db, "UHSt 3");
    const createdNamedAt = await namedAt(db, station.id);

    await renameStation(db, {
      stationId: station.id,
      name: "UHSt 3",
      author: "bernd",
    });

    expect(await namedAt(db, station.id)).toBe(createdNamedAt);
  });

  it("rejects a rename onto another Stelle's name without writing anything", async () => {
    const db = await freshDb();
    const { op, station } = await aStation(db, "UHSt 3");
    await createStation(db, {
      frameOperationId: op.id,
      name: "Ziel",
      author: "anna",
    });

    await expect(
      renameStation(db, {
        stationId: station.id,
        name: "ZIEL",
        author: "bernd",
      }),
    ).rejects.toThrow(
      new ValidationError("Eine Stelle mit diesem Namen gibt es schon."),
    );
    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
      "Ziel",
    ]);
    expect(await listEntries(db, op.id)).toHaveLength(2);
  });

  it.each(["", "   "])("rejects the empty name %j", async (name) => {
    const db = await freshDb();
    const { op, station } = await aStation(db);

    await expect(
      renameStation(db, { stationId: station.id, name, author: "bernd" }),
    ).rejects.toThrow(
      new ValidationError("Der Name der Stelle darf nicht leer sein."),
    );
    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
    ]);
  });

  it("rejects an unknown Stelle", async () => {
    const db = await freshDb();

    await expect(
      renameStation(db, {
        stationId: "00000000-0000-0000-0000-000000000000",
        name: "Ziel",
        author: "bernd",
      }),
    ).rejects.toThrow(new ValidationError("Stelle nicht gefunden."));
  });

  it("refuses to rename once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const { op, station } = await aStation(db);
    await closeFrameOperation(db, op.id);

    await expect(
      renameStation(db, {
        stationId: station.id,
        name: "UHSt 3 Nord",
        author: "bernd",
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));

    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
    ]);
  });
});

/** Wann die Stelle ihren Namen bekommen hat, in Mikrosekunden seit 1970. */
async function namedAt(db: TestDb, stationId: string): Promise<number> {
  const { rows } = await db.query<{ micros: string }>(
    "SELECT (extract(epoch FROM named_at) * 1000000)::bigint AS micros FROM stations WHERE id = $1",
    [stationId],
  );
  return Number(rows[0].micros);
}

describe("Stellen of a Rahmeneinsatz in Vorbereitung", () => {
  const planned = (db: TestDb) =>
    insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

  it("are created without an ETB entry, recorded in the technisches Protokoll", async () => {
    const db = await freshDb();
    const op = await planned(db);

    const station = await createStation(db, {
      frameOperationId: op.id,
      name: " UHSt 1 ",
      author: "anna",
    });

    expect(await listStations(db, op.id)).toEqual([
      {
        id: station.id,
        frameOperationId: op.id,
        name: "UHSt 1",
        kind: "stelle",
        mapSymbolId: null,
      },
    ]);
    expect(await listEntries(db, op.id)).toEqual([]);
    expect(await listLogEntries(db, op.id)).toMatchObject([
      {
        kind: "stelle-angelegt",
        actor: "anna",
        text: "Stelle „UHSt 1“ angelegt",
      },
    ]);
  });

  it("are renamed without an ETB entry, recorded in the technisches Protokoll", async () => {
    const db = await freshDb();
    const op = await planned(db);
    const station = await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 1",
      author: "anna",
    });

    await renameStation(db, {
      stationId: station.id,
      name: "UHSt Nord",
      author: "ben",
    });

    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt Nord",
    ]);
    expect(await listEntries(db, op.id)).toEqual([]);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "stelle-umbenannt",
      actor: "ben",
      text: "Stelle „UHSt 1“ umbenannt in „UHSt Nord“",
    });
  });

  it("still refuse a duplicate name, writing nothing", async () => {
    const db = await freshDb();
    const op = await planned(db);
    await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 1",
      author: "a",
    });

    await expect(
      createStation(db, {
        frameOperationId: op.id,
        name: "uhst 1",
        author: "a",
      }),
    ).rejects.toThrow("Eine Stelle mit diesem Namen gibt es schon.");
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("are created in parallel without deadlock, the Rahmeneinsatz locked first", async () => {
    const db = await freshDb();
    const op = await planned(db);
    const names = Array.from({ length: 10 }, (_, i) => `UHSt ${i + 1}`);

    await Promise.all(
      names.map((name) =>
        createStation(db, { frameOperationId: op.id, name, author: "anna" }),
      ),
    );

    expect(await listStations(db, op.id)).toHaveLength(10);
    expect(await listLogEntries(db, op.id)).toHaveLength(10);
  });
});

describe("linkStationSymbol", () => {
  async function setUp(db: TestDb) {
    const op = await aFrameOperation(db);
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { grundzeichen: "stelle", text: "BR N" },
      lat: 48.98,
      lng: 9.28,
    });
    return { op, room, symbol };
  }
  const logTexts = async (db: TestDb, id: string) =>
    (await listLogEntries(db, id)).map((e) => [e.kind, e.text]);

  it("links a Stelle with a Kartenzeichen and notes it in the Protokoll", async () => {
    const db = await freshDb();
    const { op, room, symbol } = await setUp(db);

    expect(
      await linkStationSymbol(db, {
        stationId: room.id,
        mapSymbolId: symbol.id,
        actor: "ben",
      }),
    ).toBe(op.id);

    expect((await listStations(db, op.id))[0].mapSymbolId).toBe(symbol.id);
    expect(await logTexts(db, op.id)).toContainEqual([
      "stelle-verknüpft",
      "Stelle „BR Nord“ mit Kartenzeichen „BR N“ verknüpft",
    ]);
  });

  it("dissolves the link", async () => {
    const db = await freshDb();
    const { op, room, symbol } = await setUp(db);
    await linkStationSymbol(db, {
      stationId: room.id,
      mapSymbolId: symbol.id,
      actor: "ben",
    });

    await linkStationSymbol(db, {
      stationId: room.id,
      mapSymbolId: null,
      actor: "ben",
    });

    expect((await listStations(db, op.id))[0].mapSymbolId).toBeNull();
    expect(await logTexts(db, op.id)).toContainEqual([
      "stelle-verknüpfung-gelöst",
      "Verknüpfung von Stelle „BR Nord“ mit Kartenzeichen „BR N“ gelöst",
    ]);
  });

  it("refuses a Kartenzeichen of another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { room } = await setUp(db);
    const other = await setUp(db);

    await expect(
      linkStationSymbol(db, {
        stationId: room.id,
        mapSymbolId: other.symbol.id,
        actor: "ben",
      }),
    ).rejects.toThrow(new ValidationError("Kartenzeichen nicht gefunden."));
  });

  it("refuses a Kartenzeichen that belongs to another Stelle", async () => {
    const db = await freshDb();
    const { op, room, symbol } = await setUp(db);
    const sued = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Süd",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await linkStationSymbol(db, {
      stationId: sued.id,
      mapSymbolId: symbol.id,
      actor: "ben",
    });

    await expect(
      linkStationSymbol(db, {
        stationId: room.id,
        mapSymbolId: symbol.id,
        actor: "ben",
      }),
    ).rejects.toThrow(
      new ValidationError("Dieses Kartenzeichen gehört schon zu „BR Süd“."),
    );
  });

  it("refuses the Einsatzstelle of an Einsatz", async () => {
    const db = await freshDb();
    const { op, room, symbol } = await setUp(db);
    await createIncident(db, {
      frameOperationId: op.id,
      title: "Sturz",
      site: { mapSymbolId: symbol.id },
      actor: "anna",
    });

    await expect(
      linkStationSymbol(db, {
        stationId: room.id,
        mapSymbolId: symbol.id,
        actor: "ben",
      }),
    ).rejects.toThrow(
      new ValidationError(
        "Dieses Kartenzeichen ist die Einsatzstelle von E 1.",
      ),
    );
  });

  it("drops the link when the Kartenzeichen is deleted", async () => {
    const db = await freshDb();
    const { op, room, symbol } = await setUp(db);
    await linkStationSymbol(db, {
      stationId: room.id,
      mapSymbolId: symbol.id,
      actor: "ben",
    });

    await db.query("DELETE FROM map_symbols WHERE id = $1", [symbol.id]);

    expect((await listStations(db, op.id))[0].mapSymbolId).toBeNull();
  });

  it("refuses a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, room, symbol } = await setUp(db);
    await closeFrameOperation(db, op.id, "chef");

    await expect(
      linkStationSymbol(db, {
        stationId: room.id,
        mapSymbolId: symbol.id,
        actor: "ben",
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));
  });
});
