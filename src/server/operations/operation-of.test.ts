import { describe, expect, it } from "vitest";
import { createVehicle } from "@/server/masterdata/vehicles";
import {
  deployVehicle,
  releaseVehicle,
} from "@/server/vehicles/operation-vehicles";
import { freshDb } from "@/test/db";
import { aJournalAndStrength } from "@/test/operation-fixture";
import {
  operationOfEntry,
  operationOfStation,
  operationOfStrengthReport,
  operationOfVehicle,
} from "./operation-of";

describe("the Einsatz of an object", () => {
  it("is found from an ETB-Eintrag, a Stelle and a Stärkemeldung", async () => {
    const db = await freshDb();
    const f = await aJournalAndStrength(db);
    expect(await operationOfEntry(f.entryId)(db)).toBe(f.operationId);
    expect(await operationOfStation(f.stationId)(db)).toBe(f.operationId);
    expect(await operationOfStrengthReport(f.reportId)(db)).toBe(f.operationId);
  });

  it("is null for an unknown or malformed ID", async () => {
    const db = await freshDb();
    for (const of of [
      operationOfEntry,
      operationOfStation,
      operationOfStrengthReport,
      operationOfVehicle,
    ]) {
      expect(await of("00000000-0000-0000-0000-000000000099")(db)).toBeNull();
      expect(await of("kein-uuid")(db)).toBeNull();
      expect(await of(7 as unknown as string)(db)).toBeNull();
    }
  });

  it("is found from a deployed vehicle, but not once it is released", async () => {
    const db = await freshDb();
    const f = await aJournalAndStrength(db);
    const vehicle = await createVehicle(
      db,
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );
    const { id } = await deployVehicle(db, {
      operationId: f.operationId,
      vehicleId: vehicle.id,
      actor: "anna",
    });
    expect(await operationOfVehicle(id)(db)).toBe(f.operationId);
    await releaseVehicle(db, { id, actor: "anna" });
    expect(await operationOfVehicle(id)(db)).toBeNull();
  });
});
