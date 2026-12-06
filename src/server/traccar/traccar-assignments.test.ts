import { describe, expect, it } from "vitest";
import type { SymbolComposition } from "@/map/composition";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import {
  createMapSymbol,
  listMapSymbols,
} from "@/server/mapsymbols/map-symbols";
import { listTracks } from "@/server/tracks/track-points";
import { ValidationError } from "@/server/validation";
import {
  deployForeignVehicle,
  linkVehicleSymbol,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import {
  applyTraccarPositions,
  assignTraccarDevice,
  markStaleTrackers,
  unassignTraccarDevice,
} from "./traccar-assignments";

const rtw: SymbolComposition = {
  grundzeichen: "kraftfahrzeug-landgebunden",
  fachaufgabe: "rettungswesen",
  organisation: "hilfsorganisation",
  text: "RTW 1",
};

const GPS_RTW = { id: 7, name: "GPS RTW" };

async function aSymbolIn(db: Db, composition = rtw) {
  const op = await insertFrameOperation(db, {
    name: "Lage",
    description: null,
  });
  const symbol = await createMapSymbol(db, {
    frameOperationId: op.id,
    composition,
    lat: 1,
    lng: 2,
  });
  return { op, symbol };
}

const position = (deviceId: number, lat: number, at: string) => ({
  deviceId,
  lat,
  lng: 10,
  fixTime: new Date(at),
});

async function symbolOf(db: Db, frameOperationId: string) {
  const [symbol] = await listMapSymbols(db, frameOperationId);
  return symbol;
}

describe("assignTraccarDevice", () => {
  it("ties the Kartenzeichen to the device and records it", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);

    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");

    expect(await symbolOf(db, op.id)).toMatchObject({
      traccarDeviceId: 7,
      positionSource: "manual",
    });
    expect(await listLogEntries(db, op.id)).toMatchObject([
      {
        kind: "traccar-zugeordnet",
        actor: "anna",
        text: "Traccar-Gerät „GPS RTW“ (ID 7) dem Kartenzeichen „RTW 1“ zugeordnet",
      },
    ]);
  });

  it("names a Kartenzeichen without Bezeichnung as such", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db, {
      grundzeichen: "kraftfahrzeug-landgebunden",
    });
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    const [entry] = await listLogEntries(db, op.id);
    expect(entry.text).toBe(
      "Traccar-Gerät „GPS RTW“ (ID 7) dem Kartenzeichen „Ohne Bezeichnung“ zugeordnet",
    );
  });

  it("refuses a device that another Kartenzeichen of the Rahmeneinsatz already has", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const second = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: { ...rtw, text: "RTW 2" },
      lat: 1,
      lng: 2,
    });
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");

    await expect(
      assignTraccarDevice(db, op.id, second.id, GPS_RTW, "anna"),
    ).rejects.toThrow(
      new ValidationError(
        "Das Traccar-Gerät ist schon dem Kartenzeichen „RTW 1“ zugeordnet.",
      ),
    );
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("lets the same device serve a Kartenzeichen in another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const a = await aSymbolIn(db);
    const b = await aSymbolIn(db);
    await assignTraccarDevice(db, a.op.id, a.symbol.id, GPS_RTW, "anna");
    await assignTraccarDevice(db, b.op.id, b.symbol.id, GPS_RTW, "anna");
    expect((await symbolOf(db, b.op.id)).traccarDeviceId).toBe(7);
  });

  it("records nothing when the device is already assigned to it", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("refuses a Kartenzeichen of another Rahmeneinsatz and leaves it unchanged", async () => {
    const db = await freshDb();
    const { symbol } = await aSymbolIn(db);
    const other = await aSymbolIn(db);
    await expect(
      assignTraccarDevice(db, other.op.id, symbol.id, GPS_RTW, "anna"),
    ).rejects.toThrow(new ValidationError("Kartenzeichen nicht gefunden."));
    expect(
      (await symbolOf(db, symbol.frameOperationId)).traccarDeviceId,
    ).toBeNull();
  });

  it("refuses an invalid device id", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    for (const id of [0, -1, 1.5, Number.NaN, "7" as never]) {
      await expect(
        assignTraccarDevice(db, op.id, symbol.id, { id, name: "x" }, "anna"),
      ).rejects.toThrow(new ValidationError("Ungültiges Traccar-Gerät."));
    }
  });
});

describe("unassignTraccarDevice", () => {
  it("releases the device; the Kartenzeichen stays put, manually placed", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await applyTraccarPositions(db, [
      position(7, 53.5, "2026-07-01T10:00:00Z"),
    ]);

    await unassignTraccarDevice(db, op.id, symbol.id, "bert");

    expect(await symbolOf(db, op.id)).toMatchObject({
      traccarDeviceId: null,
      positionSource: "manual",
      lat: 53.5,
    });
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "traccar-gelöst",
      actor: "bert",
      text: "Traccar-Gerät (ID 7) vom Kartenzeichen „RTW 1“ gelöst",
    });
  });

  it("records nothing for a Kartenzeichen without device", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await unassignTraccarDevice(db, op.id, symbol.id, "anna");
    expect(await listLogEntries(db, op.id)).toEqual([]);
  });

  it("refuses a Kartenzeichen of another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    const other = await aSymbolIn(db);
    await expect(
      unassignTraccarDevice(db, other.op.id, symbol.id, "anna"),
    ).rejects.toThrow(new ValidationError("Kartenzeichen nicht gefunden."));
    expect((await symbolOf(db, op.id)).traccarDeviceId).toBe(7);
  });
});

describe("applyTraccarPositions", () => {
  it("moves every Kartenzeichen of the device and names their Rahmeneinsätze", async () => {
    const db = await freshDb();
    const a = await aSymbolIn(db);
    const b = await aSymbolIn(db);
    await assignTraccarDevice(db, a.op.id, a.symbol.id, GPS_RTW, "anna");
    await assignTraccarDevice(db, b.op.id, b.symbol.id, GPS_RTW, "anna");

    const changed = await applyTraccarPositions(db, [
      position(7, 53.5, "2026-07-01T10:00:00Z"),
    ]);

    expect(changed.sort()).toEqual([a.op.id, b.op.id].sort());
    for (const op of [a.op, b.op]) {
      expect(await symbolOf(db, op.id)).toMatchObject({
        lat: 53.5,
        lng: 10,
        positionSource: "traccar",
        reportedAt: new Date("2026-07-01T10:00:00Z"),
      });
    }
  });

  it("records the positions as the Fahrzeugspur of the Kartenzeichen", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");

    await applyTraccarPositions(db, [
      position(7, 53.5, "2026-07-01T10:00:00Z"),
    ]);
    await applyTraccarPositions(db, [
      position(7, 53.6, "2026-07-01T10:01:00Z"),
    ]);

    expect(await listTracks(db, op.id)).toEqual([
      {
        mapSymbolId: symbol.id,
        traccarDeviceId: 7,
        label: "RTW 1",
        points: [
          { lat: 53.5, lng: 10, at: new Date("2026-07-01T10:00:00Z") },
          { lat: 53.6, lng: 10, at: new Date("2026-07-01T10:01:00Z") },
        ],
      },
    ]);
  });

  it("names the Fahrzeugspur after the linked vehicle, also a Fremdfahrzeug", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    const vehicle = await db.transaction((tx) =>
      deployForeignVehicle(tx, {
        frameOperationId: op.id,
        callSign: "Florian Remseck 1/83-1",
        vehicleType: "HLF",
        organizationalUnitName: "FF Remseck",
        crew: { leaders: 0, subLeaders: 1, crew: 5 },
        actor: "anna",
      }),
    );
    await linkVehicleSymbol(db, {
      id: vehicle.id,
      mapSymbolId: symbol.id,
      actor: "anna",
    });

    await applyTraccarPositions(db, [
      position(7, 53.5, "2026-07-01T10:00:00Z"),
    ]);

    expect((await listTracks(db, op.id))[0].label).toBe(
      "Florian Remseck 1/83-1",
    );
  });

  it("ignores devices assigned to no Kartenzeichen", async () => {
    const db = await freshDb();
    const { op } = await aSymbolIn(db);
    expect(
      await applyTraccarPositions(db, [
        position(99, 53.5, "2026-07-01T10:00:00Z"),
      ]),
    ).toEqual([]);
    expect(await symbolOf(db, op.id)).toMatchObject({
      lat: 1,
      positionSource: "manual",
    });
  });

  it("leaves a closed Rahmeneinsatz alone, but keeps its assignment", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await closeFrameOperation(db, op.id);

    expect(
      await applyTraccarPositions(db, [
        position(7, 53.5, "2026-07-01T10:00:00Z"),
      ]),
    ).toEqual([]);
    expect(await symbolOf(db, op.id)).toMatchObject({
      lat: 1,
      traccarDeviceId: 7,
    });
  });

  it("never goes back to an older fix", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await applyTraccarPositions(db, [
      position(7, 53.5, "2026-07-01T10:00:00Z"),
    ]);

    expect(
      await applyTraccarPositions(db, [
        position(7, 53.4, "2026-07-01T09:59:00Z"),
        position(7, 53.5, "2026-07-01T10:00:00Z"),
      ]),
    ).toEqual([]);
    expect((await symbolOf(db, op.id)).lat).toBe(53.5);
  });

  it("takes the newest of several fixes for one device", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await applyTraccarPositions(db, [
      position(7, 53.6, "2026-07-01T10:01:00Z"),
      position(7, 53.5, "2026-07-01T10:00:00Z"),
    ]);
    expect((await symbolOf(db, op.id)).lat).toBe(53.6);
  });

  it("skips positions outside the valid range", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await applyTraccarPositions(db, [
      position(7, 91, "2026-07-01T10:00:00Z"),
      { deviceId: 7, lat: 53, lng: 10, fixTime: new Date("kaputt") },
    ]);
    expect((await symbolOf(db, op.id)).lat).toBe(1);
  });
});

describe("markStaleTrackers", () => {
  const FIX = "2026-07-01T10:00:00Z";
  const minutesAfterFix = (minutes: number) =>
    new Date(new Date(FIX).getTime() + minutes * 60_000);

  async function tracked(db: Db) {
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await applyTraccarPositions(
      db,
      [position(7, 53.5, FIX)],
      minutesAfterFix(0),
    );
    return { op, symbol };
  }

  const technicalKinds = async (db: Db, frameOperationId: string) =>
    (await listLogEntries(db, frameOperationId))
      .map((e) => e.kind)
      .filter((k) => k === "traccar-veraltet" || k === "traccar-live");

  it("records once that a tracker went stale", async () => {
    const db = await freshDb();
    const { op } = await tracked(db);

    expect(await markStaleTrackers(db, minutesAfterFix(4))).toEqual([op.id]);
    expect(await markStaleTrackers(db, minutesAfterFix(5))).toEqual([]);

    const stale = (await listLogEntries(db, op.id)).filter(
      (e) => e.kind === "traccar-veraltet",
    );
    expect(stale).toEqual([
      expect.objectContaining({
        actor: null,
        text: "Tracker von „RTW 1“ (Traccar-Gerät ID 7) veraltet, letzte Position 01.07.26, 12:00",
      }),
    ]);
  });

  it("leaves fresh trackers, manual Kartenzeichen and closed Rahmeneinsätze alone", async () => {
    const db = await freshDb();
    const fresh = await tracked(db);
    const manual = await aSymbolIn(db);
    const closed = await tracked(db);
    await closeFrameOperation(db, closed.op.id);

    expect(await markStaleTrackers(db, minutesAfterFix(2))).toEqual([]);
    await closeFrameOperation(db, fresh.op.id);
    expect(await markStaleTrackers(db, minutesAfterFix(60))).toEqual([]);
    expect(await technicalKinds(db, manual.op.id)).toEqual([]);
  });

  it("records when a stale tracker is live again", async () => {
    const db = await freshDb();
    const { op } = await tracked(db);
    await markStaleTrackers(db, minutesAfterFix(4));

    await applyTraccarPositions(
      db,
      [position(7, 53.6, minutesAfterFix(5).toISOString())],
      minutesAfterFix(5),
    );

    expect(await technicalKinds(db, op.id)).toEqual([
      "traccar-veraltet",
      "traccar-live",
    ]);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      actor: null,
      text: "Tracker von „RTW 1“ (Traccar-Gerät ID 7) wieder live",
    });
    expect(await markStaleTrackers(db, minutesAfterFix(6))).toEqual([]);
  });

  it("stays stale when a late fix is itself old", async () => {
    const db = await freshDb();
    const { op } = await tracked(db);
    await markStaleTrackers(db, minutesAfterFix(4));

    await applyTraccarPositions(
      db,
      [position(7, 53.6, minutesAfterFix(1).toISOString())],
      minutesAfterFix(10),
    );
    await markStaleTrackers(db, minutesAfterFix(11));

    expect(await technicalKinds(db, op.id)).toEqual(["traccar-veraltet"]);
  });

  it("starts afresh when the device is assigned again", async () => {
    const db = await freshDb();
    const { op, symbol } = await tracked(db);
    await markStaleTrackers(db, minutesAfterFix(4));

    await unassignTraccarDevice(db, op.id, symbol.id, "anna");
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    await applyTraccarPositions(
      db,
      [position(7, 53.6, minutesAfterFix(5).toISOString())],
      minutesAfterFix(5),
    );
    await markStaleTrackers(db, minutesAfterFix(9));

    expect(await technicalKinds(db, op.id)).toEqual([
      "traccar-veraltet",
      "traccar-veraltet",
    ]);
  });
});

describe("Traccar in a Rahmeneinsatz in Vorbereitung", () => {
  it("moves its Kartenzeichen and records „veraltet“ only in the technisches Protokoll", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await setFrameOperationStatus(db, op.id, "planned");
    await assignTraccarDevice(db, op.id, symbol.id, GPS_RTW, "anna");
    const fix = new Date("2026-07-01T10:00:00Z");

    expect(
      await applyTraccarPositions(
        db,
        [position(7, 53.5, fix.toISOString())],
        fix,
      ),
    ).toEqual([op.id]);
    expect(await symbolOf(db, op.id)).toMatchObject({
      lat: 53.5,
      positionSource: "traccar",
    });
    expect(
      await markStaleTrackers(db, new Date(fix.getTime() + 4 * 60_000)),
    ).toEqual([op.id]);
    expect((await listLogEntries(db, op.id)).map((e) => e.kind)).toEqual([
      "traccar-zugeordnet",
      "traccar-veraltet",
    ]);
    expect(await listEntries(db, op.id)).toEqual([]);
  });
});
