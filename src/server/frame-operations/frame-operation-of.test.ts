import { describe, expect, it } from "vitest";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { createVehicle } from "@/server/masterdata/vehicles";
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { createSection } from "@/server/sections/sections";
import { acceptVehicle } from "@/server/staging/staging-stays";
import { createStation } from "@/server/strength/stations";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import {
  deployVehicle,
  releaseVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { aJournalAndStrength } from "@/test/frame-operation-fixture";
import { signInHelperDevice } from "@/test/patient-device";
import {
  frameOperationOfEntry,
  frameOperationOfIncident,
  frameOperationOfPatientDevice,
  frameOperationOfSection,
  frameOperationOfStagingStay,
  frameOperationOfStation,
  frameOperationOfStrengthReport,
  frameOperationOfUhsSection,
  frameOperationOfVehicle,
} from "./frame-operation-of";
import { insertFrameOperation } from "./frame-operations";

describe("the Rahmeneinsatz of an object", () => {
  it("is found from a UHS-Bereich", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });
    const [section] = await listUhsSections(db, op.id);
    expect(await frameOperationOfUhsSection(section.id)(db)).toBe(op.id);
  });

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
      frameOperationOfIncident,
      frameOperationOfPatientDevice,
      frameOperationOfSection,
      frameOperationOfStagingStay,
      frameOperationOfStation,
      frameOperationOfStrengthReport,
      frameOperationOfUhsSection,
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

describe("the Rahmeneinsatz of a UHS- or Helfergerät", () => {
  it("is found from the device", async () => {
    const db = await freshDb();
    const f = await aJournalAndStrength(db);
    const token = await signInHelperDevice(db, f.frameOperationId);
    const device = await findPatientDevice(db, token);
    expect(await frameOperationOfPatientDevice(device?.id ?? "")(db)).toBe(
      f.frameOperationId,
    );
  });
});

describe("the Rahmeneinsatz of an Einsatz", () => {
  it("is found from the Einsatz, open or closed", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Marathon",
      description: null,
    });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });
    expect(await frameOperationOfIncident(incident.id)(db)).toBe(op.id);
    await closeIncident(db, { id: incident.id, actor: "anna" });
    expect(await frameOperationOfIncident(incident.id)(db)).toBe(op.id);
  });
});

describe("the Rahmeneinsatz of an Abschnitt", () => {
  it("is found from the Abschnitt", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Marathon",
      description: null,
    });
    const section = await createSection(db, {
      frameOperationId: op.id,
      name: "Nord",
      actor: "anna",
    });
    expect(await frameOperationOfSection(section.id)(db)).toBe(op.id);
  });

  it("is found from a stay in a Bereitstellungsraum", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, { name: "A", description: null });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const stay = await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: room.id,
      arrival: {
        callSign: "Florian 1/44",
        vehicleType: "LF 20",
        organizationalUnitName: null,
        crew: { leaders: 1, subLeaders: 1, crew: 7 },
        arrivedAt: null,
        contactName: null,
        contactPhone: null,
        note: null,
      },
      actor: "anna",
    });

    expect(await frameOperationOfStagingStay(stay.id)(db)).toBe(op.id);
  });
});
