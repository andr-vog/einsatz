import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  activeVehicleTypeNames,
  createVehicleType,
  listVehicleTypes,
  setVehicleTypeActive,
  updateVehicleType,
} from "./vehicle-types";
import { createVehicle, listVehicles } from "./vehicles";

// „Sanitätstrupp“ kam mit Migration 086 für Trupps (Spezifikation 24) dazu.
const SEEDED = [
  "ELW",
  "GW-San",
  "KTW",
  "MTW",
  "NEF",
  "RTW",
  "Sanitätstrupp",
  "sonstiges",
];

describe("listVehicleTypes", () => {
  it("starts with the former fixed list and Sanitätstrupp, active and sorted by name", async () => {
    const db = await freshDb();

    const types = await listVehicleTypes(db);

    expect(types.map((t) => t.name)).toEqual(SEEDED);
    expect(types.every((t) => t.active)).toBe(true);
  });
});

describe("createVehicleType", () => {
  it("creates an active Fahrzeugart and records it in the Systemprotokoll", async () => {
    const db = await freshDb();

    const type = await createVehicleType(db, { name: "  RTW-I " }, "admin");

    expect(type).toMatchObject({ name: "RTW-I", active: true });
    expect(await activeVehicleTypeNames(db)).toContain("RTW-I");
    expect(await listSystemLogEntries(db)).toMatchObject([
      {
        kind: "fahrzeugart-angelegt",
        actor: "admin",
        text: "Fahrzeugart „RTW-I“ angelegt",
      },
    ]);
  });

  it("refuses a name another Fahrzeugart has, ignoring case", async () => {
    const db = await freshDb();

    await expect(
      createVehicleType(db, { name: "ktw" }, "admin"),
    ).rejects.toThrow(
      new ValidationError("Die Fahrzeugart „ktw“ gibt es schon."),
    );
  });

  it.each([
    [{ name: " " }, "Der Name der Fahrzeugart darf nicht leer sein."],
    [{ name: "x".repeat(201) }, /höchstens 200 Zeichen/],
    [null, "Ungültige Fahrzeugart."],
  ])("refuses %o", async (input, message) => {
    const db = await freshDb();
    await expect(
      createVehicleType(db, input as never, "admin"),
    ).rejects.toThrow(message);
  });
});

describe("updateVehicleType", () => {
  it("renames, carries the new name to the vehicles and records it", async () => {
    const db = await freshDb();
    const type = await createVehicleType(db, { name: "GW-SAN 25" }, "admin");
    await createVehicle(
      db,
      {
        callSign: "Rotkreuz 83/40",
        vehicleType: "GW-SAN 25",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 3 },
        composition: null,
        traccarDevice: null,
      },
      "admin",
    );

    await updateVehicleType(db, type.id, { name: "GW-San 25" }, "admin");

    expect((await listVehicles(db))[0].vehicleType).toBe("GW-San 25");
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "fahrzeugart-geändert",
      text: "Fahrzeugart „GW-SAN 25“ umbenannt in „GW-San 25“",
    });
  });

  it("records nothing when nothing changed", async () => {
    const db = await freshDb();
    const type = await createVehicleType(db, { name: "RTW-I" }, "admin");

    await updateVehicleType(db, type.id, { name: "RTW-I" }, "admin");

    expect(await listSystemLogEntries(db)).toHaveLength(1);
  });

  it("refuses an unknown Fahrzeugart", async () => {
    const db = await freshDb();
    await expect(
      updateVehicleType(db, randomUUID(), { name: "X" }, "admin"),
    ).rejects.toThrow(new ValidationError("Fahrzeugart nicht gefunden."));
  });
});

describe("setVehicleTypeActive", () => {
  it("deactivates and reactivates, recording each; inactive types are not offered", async () => {
    const db = await freshDb();
    const type = await createVehicleType(db, { name: "RTW-I" }, "admin");

    await setVehicleTypeActive(db, type.id, false, "admin");
    expect(await activeVehicleTypeNames(db)).not.toContain("RTW-I");
    await setVehicleTypeActive(db, type.id, false, "admin");
    await setVehicleTypeActive(db, type.id, true, "admin");

    expect(
      (await listSystemLogEntries(db)).map((e) => [e.kind, e.text]),
    ).toEqual([
      ["fahrzeugart-reaktiviert", "Fahrzeugart „RTW-I“ reaktiviert"],
      ["fahrzeugart-deaktiviert", "Fahrzeugart „RTW-I“ deaktiviert"],
      ["fahrzeugart-angelegt", "Fahrzeugart „RTW-I“ angelegt"],
    ]);
  });

  it("cannot be deleted or emptied", async () => {
    const db = await freshDb();
    await expect(db.query("DELETE FROM vehicle_types")).rejects.toThrow(
      /nicht löschen/,
    );
    await expect(db.query("TRUNCATE vehicle_types CASCADE")).rejects.toThrow(
      /nicht löschen/,
    );
  });
});
