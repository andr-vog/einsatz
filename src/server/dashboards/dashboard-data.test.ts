import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  type FrameOperation,
  getFrameOperation,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { appendEntry } from "@/server/journal/journal";
import { fileKeyStore } from "@/server/patient-records/key-store";
import {
  createUhsCode,
  findPatientDevice,
  type PatientDevice,
  redeemPatientCode,
  unlockUhsDevice,
} from "@/server/patient-records/patient-devices";
import { createRecord } from "@/server/patient-records/records";
import { createSection } from "@/server/sections/sections";
import { createStation } from "@/server/strength/stations";
import { recordStrengthReport } from "@/server/strength/strength-reports";
import {
  assignVehicle,
  deployForeignVehicleDirect,
  requestSpeech,
  setVehicleStatus,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { JOURNAL_LIMIT, loadDashboardData } from "./dashboard-data";

let db: Db;
let keyDir: string;
beforeEach(async () => {
  db = await freshDb();
  keyDir = mkdtempSync(join(tmpdir(), "einsatz-dashboard-"));
});
afterEach(() => {
  rmSync(keyDir, { recursive: true, force: true });
});

const reload = async (id: string) =>
  (await getFrameOperation(db, id)) as FrameOperation;

const foreign = (frameOperationId: string, callSign: string) =>
  deployForeignVehicleDirect(db, {
    frameOperationId,
    vehicle: {
      callSign,
      vehicleType: "RTW",
      organizationalUnitName: "FF Remseck",
      crew: { leaders: 0, subLeaders: 1, crew: 1 },
    },
    actor: "anna",
  });

async function uhsDevice(frameOperationId: string): Promise<PatientDevice> {
  const station = await createStation(db, {
    frameOperationId,
    name: "UHS 1",
    kind: "uhs",
    author: "anna",
  });
  const { code } = await createUhsCode(db, {
    stationId: station.id,
    actor: "chef",
  });
  const { token } = await redeemPatientCode(db, { code, pin: "4711" });
  const locked = (await findPatientDevice(db, token)) as PatientDevice;
  await unlockUhsDevice(db, {
    deviceId: locked.id,
    pin: "4711",
    operator: "Anna",
  });
  return (await findPatientDevice(db, token)) as PatientDevice;
}

describe("loadDashboardData", () => {
  it("shows the head of the Rahmeneinsatz", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const data = await loadDashboardData(db, await reload(op.id));
    expect(data.frameOperation).toEqual({
      id: op.id,
      number: op.number,
      name: "Stadtlauf",
      status: "active",
      exercise: false,
      startedAt: op.startedAt.toISOString(),
    });
  });

  it("shows the vehicles with status, speech request, Einsatz and crew", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const section = await createSection(db, {
      frameOperationId: op.id,
      name: "Nord",
      actor: "anna",
    });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 3",
      keyword: "RD 1",
      address: "Hauptstraße 1",
      sectionId: section.id,
      actor: "anna",
    });
    const rtw = await foreign(op.id, "RTW 1");
    await foreign(op.id, "KTW 2");
    await assignVehicle(db, {
      id: rtw.id,
      incidentId: incident.id,
      actor: "a",
    });
    await setVehicleStatus(db, { id: rtw.id, status: 4, actor: "a" });
    await requestSpeech(db, { id: rtw.id, request: 5, actor: "a" });

    const data = await loadDashboardData(db, await reload(op.id));
    expect(data.vehicles).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          callSign: "RTW 1",
          vehicleType: "RTW",
          organizationalUnitName: "FF Remseck",
          crew: { leaders: 0, subLeaders: 1, crew: 1 },
          status: 4,
          speechRequest: 5,
          incidentNumber: 1,
          stagingRoomName: null,
          foreign: true,
        }),
        expect.objectContaining({ callSign: "KTW 2", incidentNumber: null }),
      ]),
    );
    expect(data.incidents).toEqual([
      expect.objectContaining({
        number: 1,
        title: "Läufer km 3",
        keyword: "RD 1",
        address: "Hauptstraße 1",
        sectionName: "Nord",
        callSigns: ["RTW 1"],
        closedAt: null,
        patients: 0,
      }),
    ]);
  });

  it("marks closed Einsätze with their time", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });
    await closeIncident(db, { id: incident.id, actor: "anna" });
    const [shown] = (await loadDashboardData(db, await reload(op.id)))
      .incidents;
    expect(shown.closedAt).not.toBeNull();
  });

  it("sums the strength and shows the last report of each Stelle", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const uhs = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });
    await createStation(db, {
      frameOperationId: op.id,
      name: "Posten 2",
      author: "anna",
    });
    await db.transaction((tx) =>
      recordStrengthReport(tx, {
        stationId: uhs.id,
        values: {
          leaders: 1,
          subLeaders: 2,
          crew: 6,
          additionalPersonnel: 1,
          note: "geheim",
        },
        author: "bernd",
      }),
    );

    const { strength } = await loadDashboardData(db, await reload(op.id));
    expect(strength.total).toMatchObject({
      leaders: 1,
      subLeaders: 2,
      crew: 6,
      additionalPersonnel: 1,
      stationCount: 1,
    });
    expect(strength.stations).toEqual([
      {
        name: "UHS 1",
        latest: expect.objectContaining({ leaders: 1, crew: 6 }),
      },
      { name: "Posten 2", latest: null },
    ]);
    expect(JSON.stringify(strength)).not.toContain("geheim");
  });

  it("shows the newest ETB entries first, at most the limit, without revisions", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    for (let i = 1; i <= JOURNAL_LIMIT + 2; i++) {
      await appendEntry(db, {
        frameOperationId: op.id,
        text: `Meldung ${i}`,
        type: "manuell",
        author: "anna",
        route: { sender: "UHS 1", recipient: "EL", channel: "Funk" },
      });
    }
    const { journal } = await loadDashboardData(db, await reload(op.id));
    expect(journal).toHaveLength(JOURNAL_LIMIT);
    expect(journal[0]).toEqual({
      id: expect.any(String),
      numberLabel: expect.any(String),
      createdAt: expect.any(String),
      text: `Meldung ${JOURNAL_LIMIT + 2}`,
      manual: true,
      annulled: false,
      author: "anna",
      sender: "UHS 1",
      recipient: "EL",
      channel: "Funk",
    });
  });

  it("counts the patients, without any content", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });
    const device = await uhsDevice(op.id);
    const ctx = { db, pdb: db, keys: fileKeyStore(keyDir) };
    await createRecord(ctx, device, {
      kind: "patientenprotokoll",
      incidentId: incident.id,
    });
    await createRecord(ctx, device, { kind: "patientenprotokoll" });

    const data = await loadDashboardData(db, await reload(op.id), {
      patientDb: () => db,
    });
    expect(data.patients).toEqual({ open: 2, total: 2, withoutIncident: 1 });
    expect(data.incidents[0].patients).toBe(1);
  });

  it("shows no patient figures without the Patientenprotokoll or before the start", async () => {
    const planned = await insertFrameOperation(db, {
      name: "Vorbereitung",
      description: null,
      status: "planned",
    });
    expect(
      (
        await loadDashboardData(db, await reload(planned.id), {
          patientDb: () => db,
        })
      ).patients,
    ).toBeNull();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const before = process.env.PATIENT_DATABASE_URL;
    delete process.env.PATIENT_DATABASE_URL;
    try {
      expect(
        (await loadDashboardData(db, await reload(op.id))).patients,
      ).toBeNull();
    } finally {
      if (before !== undefined) process.env.PATIENT_DATABASE_URL = before;
    }
  });
});
