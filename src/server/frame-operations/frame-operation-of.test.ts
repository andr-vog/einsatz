import { describe, expect, it } from "vitest";
import { createVehicle } from "@/server/masterdata/vehicles";
import {
  deployVehicle,
  releaseVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { aJournalAndStrength } from "@/test/frame-operation-fixture";
import {
  frameOperationOfEntry,
  frameOperationOfStation,
  frameOperationOfStrengthReport,
  frameOperationOfVehicle,
} from "./frame-operation-of";

describe("the Rahmeneinsatz of an object", () => {
  it("is found from an ETB-Eintrag, a Stelle and a Stärkemeldung", async () => {
    const db = await freshDb();
    const f = await aJournalAndStrength(db);
    expect(await frameOperationOfEntry(f.entryId)(db)).toBe(f.frameOperationId);
    expect(await frameOperationOfStation(f.stationId)(db)).toBe(
      f.frameOperationId,
    );
    expect(await frameOperationOfStrengthReport(f.reportId)(db)).toBe(
      f.frameOperationId,
    );
  });

  it("is null for an unknown or malformed ID", async () => {
    const db = await freshDb();
    for (const of of [
      frameOperationOfEntry,
      frameOperationOfStation,
      frameOperationOfStrengthReport,
      frameOperationOfVehicle,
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
      frameOperationId: f.frameOperationId,
      vehicleId: vehicle.id,
      actor: "anna",
    });
    expect(await frameOperationOfVehicle(id)(db)).toBe(f.frameOperationId);
    await releaseVehicle(db, { id, actor: "anna" });
    expect(await frameOperationOfVehicle(id)(db)).toBeNull();
  });
});
