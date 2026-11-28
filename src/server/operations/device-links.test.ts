import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { SymbolComposition } from "@/map/composition";
import {
  createMapSymbol,
  generateDeviceLink,
  listMapSymbols,
  reportPosition,
  resolveDeviceAccess,
} from "@/server/mapsymbols/map-symbols";
import { listLogEntries } from "@/server/operationlog/operation-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { setDeviceLinksEnabled } from "./device-links";
import { getOperation, insertOperation } from "./operations";

const composition: SymbolComposition = {
  grundzeichen: "kraftfahrzeug-landgebunden",
  fachaufgabe: "rettungswesen",
  organisation: "hilfsorganisation",
};

async function anOperationWithSymbol(db: Awaited<ReturnType<typeof freshDb>>) {
  const op = await insertOperation(db, { name: "Lage", description: null });
  const symbol = await createMapSymbol(db, {
    operationId: op.id,
    composition,
    lat: 53.5,
    lng: 10,
  });
  return { op, symbol };
}

describe("setDeviceLinksEnabled", () => {
  it("starts a new Einsatz with Gerätelinks switched off", async () => {
    const db = await freshDb();
    const op = await insertOperation(db, { name: "Lage", description: null });
    expect(op.deviceLinksEnabled).toBe(false);
  });

  it("refuses a Gerätelink while they are switched off", async () => {
    const db = await freshDb();
    const { op, symbol } = await anOperationWithSymbol(db);
    await expect(generateDeviceLink(db, op.id, symbol.id)).rejects.toThrow(
      new ValidationError("Gerätelinks sind in diesem Einsatz ausgeschaltet."),
    );
  });

  it("switches them on and records it in the technisches Einsatzprotokoll", async () => {
    const db = await freshDb();
    const { op, symbol } = await anOperationWithSymbol(db);

    await setDeviceLinksEnabled(db, op.id, true, "anna");

    expect((await getOperation(db, op.id))?.deviceLinksEnabled).toBe(true);
    const token = await generateDeviceLink(db, op.id, symbol.id);
    expect(await resolveDeviceAccess(db, token)).toEqual({
      operationId: op.id,
    });
    expect(await listLogEntries(db, op.id)).toMatchObject([
      {
        kind: "gerätelinks-eingeschaltet",
        actor: "anna",
        text: "Gerätelinks eingeschaltet",
      },
    ]);
  });

  it("switching off removes every Gerätelink of the Einsatz, manually placed again", async () => {
    const db = await freshDb();
    const { op, symbol } = await anOperationWithSymbol(db);
    await setDeviceLinksEnabled(db, op.id, true, "anna");
    const token = await generateDeviceLink(db, op.id, symbol.id);
    await reportPosition(db, token, 53.6, 10.1);

    await setDeviceLinksEnabled(db, op.id, false, "bert");

    expect(await resolveDeviceAccess(db, token)).toBeNull();
    expect(await reportPosition(db, token, 53.7, 10.2)).toBeNull();
    const [after] = await listMapSymbols(db, op.id);
    expect(after).toMatchObject({
      deviceLinkToken: null,
      positionSource: "manual",
      lat: 53.6,
      lng: 10.1,
    });
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "gerätelinks-ausgeschaltet",
      actor: "bert",
      text: "Gerätelinks ausgeschaltet, 1 Gerätelink entfernt",
    });
  });

  it("leaves other Einsätze alone", async () => {
    const db = await freshDb();
    const { op } = await anOperationWithSymbol(db);
    const other = await anOperationWithSymbol(db);
    await setDeviceLinksEnabled(db, other.op.id, true, "anna");
    const token = await generateDeviceLink(db, other.op.id, other.symbol.id);

    await setDeviceLinksEnabled(db, op.id, true, "anna");
    await setDeviceLinksEnabled(db, op.id, false, "anna");

    expect(await resolveDeviceAccess(db, token)).toEqual({
      operationId: other.op.id,
    });
    expect(await listLogEntries(db, other.op.id)).toHaveLength(1);
  });

  it("records nothing when the setting does not change", async () => {
    const db = await freshDb();
    const { op } = await anOperationWithSymbol(db);
    await setDeviceLinksEnabled(db, op.id, false, "anna");
    await setDeviceLinksEnabled(db, op.id, true, "anna");
    await setDeviceLinksEnabled(db, op.id, true, "anna");
    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("refuses an unknown Einsatz", async () => {
    const db = await freshDb();
    await expect(
      setDeviceLinksEnabled(db, randomUUID(), true, "anna"),
    ).rejects.toThrow(new ValidationError("Einsatz nicht gefunden."));
  });
});
