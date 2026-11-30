import { describe, expect, it } from "vitest";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import {
  FRAME_OPERATION_PLANNED,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { createStation, listStations, renameStation } from "./stations";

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
      { id: created.id, frameOperationId: op.id, name: "UHSt 3" },
    ]);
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

  it("still accepts a Stelle once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await closeFrameOperation(db, op.id);

    await createStation(db, {
      frameOperationId: op.id,
      name: "UHSt 3",
      author: "anna",
    });

    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3",
    ]);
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
      { id: station.id, frameOperationId: op.id, name: "UHSt 3 Nord" },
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

  it("still renames once the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const { op, station } = await aStation(db);
    await closeFrameOperation(db, op.id);

    await renameStation(db, {
      stationId: station.id,
      name: "UHSt 3 Nord",
      author: "bernd",
    });

    expect((await listStations(db, op.id)).map((s) => s.name)).toEqual([
      "UHSt 3 Nord",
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
  it("cannot be created, since „Stelle angelegt“ is an ETB entry", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

    await expect(
      createStation(db, {
        frameOperationId: op.id,
        name: "UHSt 1",
        author: "anna",
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_PLANNED));
    expect(await listStations(db, op.id)).toEqual([]);
    expect(await listEntries(db, op.id)).toEqual([]);
  });
});
