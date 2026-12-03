import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  MAX_COMPOSITION_FIELD_LENGTH,
  type SymbolComposition,
} from "@/map/composition";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  FRAME_OPERATION_CLOSED,
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { createIncident, getIncident } from "@/server/incidents/incidents";
import {
  applyTraccarPositions,
  assignTraccarDevice,
} from "@/server/traccar/traccar-assignments";
import { ValidationError } from "@/server/validation";
import { freshDb, raceBehindLock } from "@/test/db";
import {
  createMapSymbol,
  deleteMapSymbol,
  listMapSymbols,
  moveMapSymbol,
  updateMapSymbolComposition,
} from "./map-symbols";

const composition: SymbolComposition = {
  grundzeichen: "kraftfahrzeug-landgebunden",
  fachaufgabe: "rettungswesen",
  organisation: "hilfsorganisation",
};

async function aFrameOperation(db: Db) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

/** Ein Rahmeneinsatz mit einem Kartenzeichen bei 1/2. */
async function aSymbolIn(db: Db) {
  const op = await aFrameOperation(db);
  const symbol = await createMapSymbol(db, {
    frameOperationId: op.id,
    composition,
    lat: 1,
    lng: 2,
  });
  return { op, symbol };
}

describe("map symbols repository", () => {
  it("creates a symbol and lists it with its composition and position", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const created = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition,
      lat: 53.55,
      lng: 9.99,
    });
    expect(created.id).toBeTruthy();

    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({ id: created.id, lat: 53.55, lng: 9.99 });
    expect(loaded.composition).toEqual(composition);
  });

  it("creates a symbol with a manual position source", async () => {
    const db = await freshDb();
    const { op } = await aSymbolIn(db);
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({
      positionSource: "manual",
      reportedAt: null,
    });
  });

  it("rejects a malformed composition and persists nothing", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const create = (c: unknown) =>
      createMapSymbol(db, {
        frameOperationId: op.id,
        composition: c as SymbolComposition,
        lat: 53.55,
        lng: 9.99,
      });

    await expect(create("not-an-object")).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(create(null)).rejects.toBeInstanceOf(ValidationError);
    await expect(create({ unbekannt: "x" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(create({ text: 42 })).rejects.toBeInstanceOf(ValidationError);
    // Der Server bleibt autoritativ über die Feldlänge (nicht nur das Formular).
    await expect(
      create({ text: "x".repeat(MAX_COMPOSITION_FIELD_LENGTH + 1) }),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(await listMapSymbols(db, op.id)).toHaveLength(0);
  });

  it("accepts a composition with free text/symbol values (no value-enum check)", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const free: SymbolComposition = {
      text: "Rotkreuz Musterstadt 83/1",
      symbol: "irgendein-frei-gewählter-wert",
    };
    const created = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: free,
      lat: 53.55,
      lng: 9.99,
    });
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.composition).toEqual(free);
    expect(loaded.id).toBe(created.id);
  });

  it("accepts a composition that sets every DV-102 axis", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const full: SymbolComposition = {
      grundzeichen: "taktische-formation",
      organisation: "hilfsorganisation",
      fachaufgabe: "rettungswesen",
      einheit: "zug",
      verwaltungsstufe: "kreis",
      funktion: "fuehrung",
      symbol: "transport",
      text: "Rotkreuz Musterstadt 83/1",
    };
    await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: full,
      lat: 53.55,
      lng: 9.99,
    });
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.composition).toEqual(full);
  });

  it("updateMapSymbolComposition rejects a malformed composition and keeps the old value", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await expect(
      updateMapSymbolComposition(db, symbol.frameOperationId, symbol.id, {
        böse: "x",
      } as unknown as SymbolComposition),
    ).rejects.toBeInstanceOf(ValidationError);
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.composition).toEqual(composition);
  });

  it("resets the position source to manual when the symbol is moved by hand", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );
    await applyTraccarPositions(db, [
      { deviceId: 7, lat: 53, lng: 9, fixTime: new Date() },
    ]); // wird 'traccar'

    await moveMapSymbol(db, symbol.frameOperationId, symbol.id, 5, 6); // Führungskraft verschiebt manuell
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({ lat: 5, lng: 6, positionSource: "manual" });
  });

  it("scopes symbols to their frame operation", async () => {
    const db = await freshDb();
    await aSymbolIn(db);
    const b = await aFrameOperation(db);
    expect(await listMapSymbols(db, b.id)).toHaveLength(0);
  });

  it("moves a symbol to a new position, keeping only the latest", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await moveMapSymbol(db, symbol.frameOperationId, symbol.id, 10, 20);

    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({ lat: 10, lng: 20 });
  });

  it("updates the composition, leaving the position unchanged", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const next: SymbolComposition = {
      grundzeichen: "ortsfeste-stelle",
      organisation: "feuerwehr",
      text: "FW 1",
    };
    await updateMapSymbolComposition(
      db,
      symbol.frameOperationId,
      symbol.id,
      next,
    );

    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.composition).toEqual(next);
    expect(loaded).toMatchObject({ lat: 1, lng: 2 });
  });

  it("deletes a symbol", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await deleteMapSymbol(db, symbol.frameOperationId, symbol.id, "anna", true);
    expect(await listMapSymbols(db, op.id)).toHaveLength(0);
    expect(await listLogEntries(db, op.id)).toHaveLength(0);
  });

  it("records that it was the Einsatzstelle of an Einsatz, which keeps no site", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      site: { lat: 1, lng: 2 },
      actor: "anna",
    });

    await deleteMapSymbol(
      db,
      op.id,
      incident.mapSymbolId as string,
      "bernd",
      false,
    );

    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "einsatz-geändert",
      actor: "bernd",
      text: "Einsatzstelle von Einsatz 1 gelöscht",
    });
    expect((await getIncident(db, incident.id))?.mapSymbolId).toBeNull();
  });

  it("records the release when the deleted symbol followed a Traccar device", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );

    await deleteMapSymbol(db, op.id, symbol.id, "berta", true);

    expect(await listMapSymbols(db, op.id)).toHaveLength(0);
    const [, released] = await listLogEntries(db, op.id);
    expect(released).toMatchObject({
      kind: "traccar-gelöst",
      actor: "berta",
      text: "Traccar-Gerät (ID 7) gelöst, Kartenzeichen „Ohne Bezeichnung“ gelöscht",
    });
  });

  it("keeps a symbol that follows a Traccar-Gerät for whoever may not release it", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );

    await expect(
      deleteMapSymbol(db, op.id, symbol.id, "carla", false),
    ).rejects.toThrow(
      "Ein Kartenzeichen mit Traccar-Gerät dürfen nur Führung und Admin löschen.",
    );

    expect(await listMapSymbols(db, op.id)).toHaveLength(1);
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("keeps the symbol and logs nothing when the delete is refused", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );

    await expect(
      deleteMapSymbol(db, op.id, randomUUID(), "berta", true),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(await listMapSymbols(db, op.id)).toHaveLength(1);
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("rejects placing a symbol at out-of-range coordinates", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await expect(
      createMapSymbol(db, {
        frameOperationId: op.id,
        composition,
        lat: 200,
        lng: 9,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await listMapSymbols(db, op.id)).toHaveLength(0);
  });

  it("rejects moving a symbol to invalid coordinates", async () => {
    const db = await freshDb();
    const { symbol } = await aSymbolIn(db);
    await expect(
      moveMapSymbol(db, symbol.frameOperationId, symbol.id, Number.NaN, 9.99),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

const changes: {
  name: string;
  change: (db: Db, frameOperationId: string, id: string) => Promise<unknown>;
}[] = [
  {
    name: "moveMapSymbol",
    change: (db, op, id) => moveMapSymbol(db, op, id, 50, 8),
  },
  {
    name: "updateMapSymbolComposition",
    change: (db, op, id) =>
      updateMapSymbolComposition(db, op, id, { text: "neu" }),
  },
  {
    name: "deleteMapSymbol",
    change: (db, op, id) => deleteMapSymbol(db, op, id, "anna", true),
  },
];

async function aSymbolIdIn(db: Db) {
  const { op, symbol } = await aSymbolIn(db);
  return { frameOperationId: op.id, symbolId: symbol.id };
}

describe.each(changes)("$name", ({ change }) => {
  it("changes a Kartenzeichen of the named Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { frameOperationId, symbolId } = await aSymbolIdIn(db);
    const before = await listMapSymbols(db, frameOperationId);

    await change(db, frameOperationId, symbolId);

    expect(await listMapSymbols(db, frameOperationId)).not.toEqual(before);
  });

  it("refuses a Kartenzeichen of another Rahmeneinsatz and leaves it unchanged", async () => {
    const db = await freshDb();
    const { frameOperationId, symbolId } = await aSymbolIdIn(db);
    const other = await aFrameOperation(db);
    const before = await listMapSymbols(db, frameOperationId);

    await expect(change(db, other.id, symbolId)).rejects.toThrow(
      new ValidationError("Kartenzeichen nicht gefunden."),
    );
    expect(await listMapSymbols(db, frameOperationId)).toEqual(before);
  });

  it("refuses a change once the Rahmeneinsatz is closed, even while closing is in flight", async () => {
    const db = await freshDb();
    const { frameOperationId, symbolId } = await aSymbolIdIn(db);
    const before = await listMapSymbols(db, frameOperationId);

    const [result] = await raceBehindLock(
      db,
      `UPDATE frame_operations SET status = 'closed' WHERE id = '${frameOperationId}'`,
      [() => change(db, frameOperationId, symbolId)],
    );

    expect(result).toEqual({
      status: "rejected",
      reason: new ValidationError(FRAME_OPERATION_CLOSED),
    });
    expect(await listMapSymbols(db, frameOperationId)).toEqual(before);
  });

  it("reports a Kartenzeichen that no longer exists", async () => {
    const db = await freshDb();
    const { frameOperationId, symbolId } = await aSymbolIdIn(db);
    await deleteMapSymbol(db, frameOperationId, symbolId, "anna", true);

    await expect(change(db, frameOperationId, symbolId)).rejects.toThrow(
      new ValidationError("Kartenzeichen nicht gefunden."),
    );
  });
});

describe("createMapSymbol in a closed Rahmeneinsatz", () => {
  it("refuses the new Kartenzeichen", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await setFrameOperationStatus(db, op.id, "closed");

    await expect(
      createMapSymbol(db, {
        frameOperationId: op.id,
        composition,
        lat: 1,
        lng: 2,
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));
    expect(await listMapSymbols(db, op.id)).toEqual([]);
  });
});
