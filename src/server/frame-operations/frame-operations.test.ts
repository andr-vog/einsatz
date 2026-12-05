import { describe, expect, it } from "vitest";
import type { MapView } from "@/map/view";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  FRAME_OPERATION_PLANNED,
  getFrameOperation,
  insertFrameOperation,
  listFrameOperations,
  lockActiveFrameOperation,
  lockOpenFrameOperation,
  setDefaultView,
  setFrameOperationStatus,
} from "./frame-operations";

describe("frame operations repository", () => {
  it("inserts an active frame operation and reads it back", async () => {
    const db = await freshDb();
    const created = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: "Deich Nord",
    });
    expect(created).toMatchObject({
      name: "Hochwasser",
      description: "Deich Nord",
      status: "active",
    });
    expect(created.startedAt).toBeInstanceOf(Date);
    expect(created.defaultView).toBeNull();

    const found = await getFrameOperation(db, created.id);
    expect(found).toMatchObject({ id: created.id, name: "Hochwasser" });
  });

  it("returns null for an unknown frame operation", async () => {
    const db = await freshDb();
    expect(
      await getFrameOperation(db, "00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
  });

  it("returns null for an id that is not a UUID", async () => {
    const db = await freshDb();
    expect(await getFrameOperation(db, "marker-icon.png")).toBeNull();
  });

  it("finds a frame operation by its id in upper case", async () => {
    const db = await freshDb();
    const created = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    expect(await getFrameOperation(db, created.id.toUpperCase())).toMatchObject(
      {
        id: created.id,
      },
    );
  });

  it("persists a default map view that reads back on the frame operation", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    await setDefaultView(db, op.id, { lat: 53.55, lng: 9.99, zoom: 13 });

    const reloaded = await getFrameOperation(db, op.id);
    expect(reloaded?.defaultView).toEqual({ lat: 53.55, lng: 9.99, zoom: 13 });
  });

  it("refuses a default view for a closed Rahmeneinsatz, even one closed meanwhile", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    await setFrameOperationStatus(db, op.id, "closed");

    await expect(
      setDefaultView(db, op.id, { lat: 53.55, lng: 9.99, zoom: 13 }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
    expect((await getFrameOperation(db, op.id))?.defaultView).toBeNull();
  });

  it("stores only the position and zoom of a default view", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    const view = { lat: 53.55, lng: 9.99, zoom: 13, extra: "x".repeat(1000) };

    await setDefaultView(db, op.id, view);

    const reloaded = await getFrameOperation(db, op.id);
    expect(reloaded?.defaultView).toStrictEqual({
      lat: 53.55,
      lng: 9.99,
      zoom: 13,
    });
  });

  it("rejects a default view with invalid coordinates or zoom, writing nothing", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    const set = (view: MapView) => setDefaultView(db, op.id, view);

    await expect(
      set({ lat: Number.NaN, lng: 9.99, zoom: 13 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      set({ lat: 53.55, lng: 9.99, zoom: 20 }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      set({ lat: 53.55, lng: 9.99, zoom: -1 }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect((await getFrameOperation(db, op.id))?.defaultView).toBeNull();
  });

  it("accepts a default view at the tile-layer max zoom (19)", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    await setDefaultView(db, op.id, { lat: 53.55, lng: 9.99, zoom: 19 });
    expect((await getFrameOperation(db, op.id))?.defaultView).toEqual({
      lat: 53.55,
      lng: 9.99,
      zoom: 19,
    });
  });

  it("inserts a Rahmeneinsatz in Vorbereitung with its geplanter Beginn", async () => {
    const db = await freshDb();
    const plannedStart = new Date("2026-12-05T07:00:00Z");
    const created = await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
      plannedStart,
    });
    expect(created).toMatchObject({
      status: "planned",
      plannedStart,
      notConducted: false,
    });
    expect(await getFrameOperation(db, created.id)).toMatchObject({
      status: "planned",
      plannedStart,
    });
  });

  it("is a Rahmeneinsatz unless inserted as an Einzeleinsatz", async () => {
    const db = await freshDb();
    const frame = await insertFrameOperation(db, {
      name: "Marathon",
      description: null,
    });
    const single = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    expect(frame.kind).toBe("frame");
    expect((await getFrameOperation(db, single.id))?.kind).toBe("single");
  });

  it("has no geplanter Beginn unless one is given", async () => {
    const db = await freshDb();
    const created = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    expect(created.plannedStart).toBeNull();
    expect(created.notConducted).toBe(false);
  });

  it("refuses „nicht durchgeführt“ on a Rahmeneinsatz that is not closed", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
      status: "planned",
    });
    await expect(
      db.query(
        "UPDATE frame_operations SET not_conducted = true WHERE id = $1",
        [op.id],
      ),
    ).rejects.toThrow(/frame_operations_not_conducted_check/);
  });

  it("lists all frame operations, newest first", async () => {
    const db = await freshDb();
    await insertFrameOperation(db, { name: "Erst", description: null });
    await insertFrameOperation(db, { name: "Zweit", description: null });
    const all = await listFrameOperations(db);
    expect(all).toHaveLength(2);
    expect(all.map((o) => o.name)).toContain("Erst");
    expect(all.map((o) => o.name)).toContain("Zweit");
  });
});

describe("an Rahmeneinsatz in the database", () => {
  it("cannot be deleted, whether running or closed", async () => {
    const db = await freshDb();
    const running = await insertFrameOperation(db, {
      name: "Läuft",
      description: null,
    });
    const closed = await insertFrameOperation(db, {
      name: "Ruhig",
      description: null,
    });
    await setFrameOperationStatus(db, closed.id, "closed");

    for (const op of [running, closed]) {
      await expect(
        db.query("DELETE FROM frame_operations WHERE id = $1", [op.id]),
      ).rejects.toThrow(/Rahmeneinsätze lassen sich nicht löschen/);
      expect(await getFrameOperation(db, op.id)).not.toBeNull();
    }
  });

  it("cannot be emptied with TRUNCATE either", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    await expect(db.query("TRUNCATE frame_operations CASCADE")).rejects.toThrow(
      /Rahmeneinsätze lassen sich nicht löschen/,
    );
    expect(await getFrameOperation(db, op.id)).not.toBeNull();
  });
});

describe("the number of a Rahmeneinsatz", () => {
  const year = () =>
    Number(
      new Intl.DateTimeFormat("de-DE", {
        year: "numeric",
        timeZone: "Europe/Berlin",
      }).format(new Date()),
    );

  it("counts up within the year of creation", async () => {
    const db = await freshDb();
    const first = await insertFrameOperation(db, {
      name: "Stadtlauf",
      description: null,
    });
    const second = await insertFrameOperation(db, {
      name: "Fest",
      description: null,
      status: "planned",
    });
    expect([first.number, second.number]).toEqual([
      `${year()}-001`,
      `${year()}-002`,
    ]);
    expect((await getFrameOperation(db, second.id))?.number).toBe(
      `${year()}-002`,
    );
  });

  it("gives parallel creations distinct numbers", async () => {
    const db = await freshDb();
    const created = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        db.transaction((tx) =>
          insertFrameOperation(tx, { name: `Lage ${i}`, description: null }),
        ),
      ),
    );
    expect(new Set(created.map((o) => o.number)).size).toBe(5);
  });

  it("starts again at 1 in a new year", async () => {
    const db = await freshDb();
    await db.query(
      `ALTER TABLE frame_operations DISABLE TRIGGER frame_operations_number_fixed;
       INSERT INTO frame_operations (id, name) VALUES (gen_random_uuid(), 'Alt');
       UPDATE frame_operations SET year = year - 1;
       ALTER TABLE frame_operations ENABLE TRIGGER frame_operations_number_fixed;`,
    );
    const op = await insertFrameOperation(db, {
      name: "Neu",
      description: null,
    });
    expect(op.number).toBe(`${year()}-001`);
  });

  it("cannot be changed", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Stadtlauf",
      description: null,
    });
    await expect(
      db.query("UPDATE frame_operations SET number = 7 WHERE id = $1", [op.id]),
    ).rejects.toThrow(/Nummer eines Rahmeneinsatzes/);
  });
});

describe("lockOpenFrameOperation", () => {
  it("locks an active Rahmeneinsatz and refuses a closed or unknown one", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });

    await expect(
      db.transaction((tx) => lockOpenFrameOperation(tx, op.id)),
    ).resolves.toBe("active");
    await setFrameOperationStatus(db, op.id, "closed");
    await expect(
      db.transaction((tx) => lockOpenFrameOperation(tx, op.id)),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
    await expect(
      db.transaction((tx) =>
        lockOpenFrameOperation(tx, "00000000-0000-4000-8000-000000000000"),
      ),
    ).rejects.toThrow("Rahmeneinsatz nicht gefunden.");
  });

  it("locks a Rahmeneinsatz in Vorbereitung and says so", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
      status: "planned",
    });
    await expect(
      db.transaction((tx) => lockOpenFrameOperation(tx, op.id)),
    ).resolves.toBe("planned");
  });
});

describe("lockActiveFrameOperation", () => {
  it("locks only an active Rahmeneinsatz", async () => {
    const db = await freshDb();
    const active = await insertFrameOperation(db, {
      name: "Läuft",
      description: null,
    });
    const planned = await insertFrameOperation(db, {
      name: "Morgen",
      description: null,
      status: "planned",
    });
    await expect(
      db.transaction((tx) => lockActiveFrameOperation(tx, active.id)),
    ).resolves.toBeUndefined();
    await expect(
      db.transaction((tx) => lockActiveFrameOperation(tx, planned.id)),
    ).rejects.toThrow(FRAME_OPERATION_PLANNED);
    await setFrameOperationStatus(db, active.id, "closed");
    await expect(
      db.transaction((tx) => lockActiveFrameOperation(tx, active.id)),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });
});
