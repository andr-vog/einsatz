import { describe, expect, it } from "vitest";
import {
  MAX_COMPOSITION_FIELD_LENGTH,
  type SymbolComposition,
} from "@/map/composition";
import type { Db } from "@/server/db/db";
import { setDeviceLinksEnabled } from "@/server/operations/device-links";
import {
  closeOperation,
  reopenOperation,
} from "@/server/operations/operation-lifecycle";
import { insertOperation } from "@/server/operations/operations";
import { assignTraccarDevice } from "@/server/traccar/traccar-assignments";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createMapSymbol,
  deleteMapSymbol,
  generateDeviceLink,
  listMapSymbols,
  moveMapSymbol,
  removeAllDeviceLinks,
  removeDeviceLink,
  reportPosition,
  resolveDeviceAccess,
  updateMapSymbolComposition,
} from "./map-symbols";

const composition: SymbolComposition = {
  grundzeichen: "kraftfahrzeug-landgebunden",
  fachaufgabe: "rettungswesen",
  organisation: "hilfsorganisation",
};

async function anOperation(db: Db) {
  const op = await insertOperation(db, {
    name: "Hochwasser",
    description: null,
  });
  await setDeviceLinksEnabled(db, op.id, true, "anna");
  return op;
}

/** Ein Einsatz mit einem Kartenzeichen bei 1/2. */
async function aSymbolIn(db: Db) {
  const op = await anOperation(db);
  const symbol = await createMapSymbol(db, {
    operationId: op.id,
    composition,
    lat: 1,
    lng: 2,
  });
  return { op, symbol };
}

describe("map symbols repository", () => {
  it("creates a symbol and lists it with its composition and position", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    const created = await createMapSymbol(db, {
      operationId: op.id,
      composition,
      lat: 53.55,
      lng: 9.99,
    });
    expect(created.id).toBeTruthy();

    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({ id: created.id, lat: 53.55, lng: 9.99 });
    expect(loaded.composition).toEqual(composition);
  });

  it("creates a symbol with a manual position source and no device link", async () => {
    const db = await freshDb();
    const { op } = await aSymbolIn(db);
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({
      positionSource: "manual",
      deviceLinkToken: null,
      reportedAt: null,
    });
  });

  it("rejects a malformed composition and persists nothing", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    const create = (c: unknown) =>
      createMapSymbol(db, {
        operationId: op.id,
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
    const op = await anOperation(db);
    const free: SymbolComposition = {
      text: "Rotkreuz Musterstadt 83/1",
      symbol: "irgendein-frei-gewählter-wert",
    };
    const created = await createMapSymbol(db, {
      operationId: op.id,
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
    const op = await anOperation(db);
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
      operationId: op.id,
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
      updateMapSymbolComposition(db, symbol.operationId, symbol.id, {
        böse: "x",
      } as unknown as SymbolComposition),
    ).rejects.toBeInstanceOf(ValidationError);
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.composition).toEqual(composition);
  });

  it("gives no Gerätelink to a Kartenzeichen that has a Traccar-Gerät", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await assignTraccarDevice(
      db,
      op.id,
      symbol.id,
      { id: 7, name: "GPS" },
      "anna",
    );
    await expect(generateDeviceLink(db, op.id, symbol.id)).rejects.toThrow(
      new ValidationError(
        "Das Kartenzeichen hat ein Traccar-Gerät; erst die Zuordnung lösen.",
      ),
    );
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.deviceLinkToken).toBeNull();
  });

  it("resets the position source to manual when the symbol is moved by hand", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);
    await reportPosition(db, token, 53, 9, new Date()); // wird 'device'

    await moveMapSymbol(db, symbol.operationId, symbol.id, 5, 6); // Führungskraft verschiebt manuell
    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({ lat: 5, lng: 6, positionSource: "manual" });
  });

  it("reports a live position that overrides the manual one, even after a manual move", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);

    await moveMapSymbol(db, symbol.operationId, symbol.id, 10, 20); // Verbindung riss ab, manuell verschoben
    const at = new Date("2026-07-03T12:00:00Z");
    expect(await reportPosition(db, token, 53.5, 9.9, at)).toEqual({
      operationId: op.id,
      stored: true,
    });

    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded).toMatchObject({
      lat: 53.5,
      lng: 9.9,
      positionSource: "device",
    });
    expect(loaded.reportedAt?.toISOString()).toBe(at.toISOString());
  });

  it("stores only one of two concurrent reports at the same moment", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);
    const at = new Date("2026-07-03T12:00:00Z");

    const results = await Promise.all([
      reportPosition(db, token, 50, 8, at),
      reportPosition(db, token, 51, 7, at),
    ]);

    expect(results.map((r) => r?.stored).sort()).toEqual([false, true]);
    expect(results.every((r) => r?.operationId === op.id)).toBe(true);
  });

  it("denies a position report for an unknown or regenerated token", async () => {
    const db = await freshDb();
    const { symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);
    await generateDeviceLink(db, symbol.operationId, symbol.id); // Token neu generiert → alter ungültig

    expect(await reportPosition(db, token, 50, 8, new Date())).toBeNull();
    expect(
      await reportPosition(db, "never-issued", 50, 8, new Date()),
    ).toBeNull();
  });

  it("denies reports for a closed operation and accepts again once reopened", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);

    await closeOperation(db, op.id);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);
    expect(await reportPosition(db, token, 50, 8, new Date())).toBeNull();

    await reopenOperation(db, op.id);
    expect(await reportPosition(db, token, 51, 7, new Date())).toEqual({
      operationId: op.id,
      stored: true,
    });
  });

  it("denies reports over a link from before closing, also after reopening", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);

    await closeOperation(db, op.id);
    await reopenOperation(db, op.id);

    expect(await reportPosition(db, token, 51, 7, new Date())).toBeNull();
  });

  it("resolves device access to the symbol and operation only while the operation is active", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);

    expect(await resolveDeviceAccess(db, token)).toEqual({
      operationId: op.id,
    });
    expect(await resolveDeviceAccess(db, "nope")).toBeNull();

    await closeOperation(db, op.id);
    expect(await resolveDeviceAccess(db, token)).toBeNull(); // abgeschlossen → kein Zugang

    await reopenOperation(db, op.id);
    await generateDeviceLink(db, symbol.operationId, symbol.id); // Token neu generiert
    expect(await resolveDeviceAccess(db, token)).toBeNull(); // alter Link ungültig
  });

  it("removes a device link so the old link has no access and a new one can be generated", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);

    await reportPosition(db, token, 53.6, 10.1);

    await removeDeviceLink(db, symbol.operationId, symbol.id);

    expect((await listMapSymbols(db, op.id))[0]).toMatchObject({
      deviceLinkToken: null,
      lat: 53.6,
      lng: 10.1,
      positionSource: "manual",
    });
    expect(await resolveDeviceAccess(db, token)).toBeNull();
    const fresh = await generateDeviceLink(db, symbol.operationId, symbol.id);
    expect(await resolveDeviceAccess(db, fresh)).toEqual({
      operationId: op.id,
    });
  });

  it("generates a device link and regenerating yields a different token", async () => {
    const db = await freshDb();
    const { symbol } = await aSymbolIn(db);

    const token = await generateDeviceLink(db, symbol.operationId, symbol.id);
    expect(token).toBeTruthy();
    const regenerated = await generateDeviceLink(
      db,
      symbol.operationId,
      symbol.id,
    );
    expect(regenerated).not.toBe(token);
  });

  it("scopes symbols to their operation", async () => {
    const db = await freshDb();
    await aSymbolIn(db);
    const b = await anOperation(db);
    expect(await listMapSymbols(db, b.id)).toHaveLength(0);
  });

  it("moves a symbol to a new position, keeping only the latest", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await moveMapSymbol(db, symbol.operationId, symbol.id, 10, 20);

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
    await updateMapSymbolComposition(db, symbol.operationId, symbol.id, next);

    const [loaded] = await listMapSymbols(db, op.id);
    expect(loaded.composition).toEqual(next);
    expect(loaded).toMatchObject({ lat: 1, lng: 2 });
  });

  it("deletes a symbol", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    await deleteMapSymbol(db, symbol.operationId, symbol.id);
    expect(await listMapSymbols(db, op.id)).toHaveLength(0);
  });

  it("rejects placing a symbol at out-of-range coordinates", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    await expect(
      createMapSymbol(db, {
        operationId: op.id,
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
      moveMapSymbol(db, symbol.operationId, symbol.id, Number.NaN, 9.99),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

const changes: {
  name: string;
  change: (db: Db, operationId: string, id: string) => Promise<unknown>;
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
    change: (db, op, id) => deleteMapSymbol(db, op, id),
  },
  {
    name: "generateDeviceLink",
    change: (db, op, id) => generateDeviceLink(db, op, id),
  },
  {
    name: "removeDeviceLink",
    change: (db, op, id) => removeDeviceLink(db, op, id),
  },
];

/** Ein Kartenzeichen mit Gerätelink, damit jede Änderung etwas ändert. */
async function aLinkedSymbolIn(db: Db) {
  const { op, symbol } = await aSymbolIn(db);
  await generateDeviceLink(db, op.id, symbol.id);
  return { operationId: op.id, symbolId: symbol.id };
}

describe.each(changes)("$name", ({ change }) => {
  it("changes a Kartenzeichen of the named Einsatz", async () => {
    const db = await freshDb();
    const { operationId, symbolId } = await aLinkedSymbolIn(db);
    const before = await listMapSymbols(db, operationId);

    await change(db, operationId, symbolId);

    expect(await listMapSymbols(db, operationId)).not.toEqual(before);
  });

  it("refuses a Kartenzeichen of another Einsatz and leaves it unchanged", async () => {
    const db = await freshDb();
    const { operationId, symbolId } = await aLinkedSymbolIn(db);
    const other = await anOperation(db);
    const before = await listMapSymbols(db, operationId);

    await expect(change(db, other.id, symbolId)).rejects.toThrow(
      new ValidationError("Kartenzeichen nicht gefunden."),
    );
    expect(await listMapSymbols(db, operationId)).toEqual(before);
  });

  it("reports a Kartenzeichen that no longer exists", async () => {
    const db = await freshDb();
    const { operationId, symbolId } = await aLinkedSymbolIn(db);
    await deleteMapSymbol(db, operationId, symbolId);

    await expect(change(db, operationId, symbolId)).rejects.toThrow(
      new ValidationError("Kartenzeichen nicht gefunden."),
    );
  });
});

describe("removeAllDeviceLinks", () => {
  it("makes Kartenzeichen whose device had reported manually placed again", async () => {
    const db = await freshDb();
    const { op, symbol } = await aSymbolIn(db);
    const token = await generateDeviceLink(db, op.id, symbol.id);
    await reportPosition(db, token, 53.6, 10.1);

    await removeAllDeviceLinks(db, op.id);

    expect((await listMapSymbols(db, op.id))[0]).toMatchObject({
      lat: 53.6,
      lng: 10.1,
      deviceLinkToken: null,
      positionSource: "manual",
    });
  });

  it("leaves another Einsatz's Gerätelinks alone", async () => {
    const db = await freshDb();
    const { operationId } = await aLinkedSymbolIn(db);
    const other = await aLinkedSymbolIn(db);
    const otherBefore = await listMapSymbols(db, other.operationId);

    await removeAllDeviceLinks(db, operationId);

    expect(await listMapSymbols(db, other.operationId)).toEqual(otherBefore);
  });
});
