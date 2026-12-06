import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createArea } from "@/server/areas/areas";
import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  type FrameOperation,
  getFrameOperation,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { appendEntry } from "@/server/journal/journal";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { saveNote } from "@/server/notes/frame-operation-notes";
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
import { acceptVehicle } from "@/server/staging/staging-stays";
import { createStation, linkStationSymbol } from "@/server/strength/stations";
import { recordStrengthReport } from "@/server/strength/strength-reports";
import { createUhsSection } from "@/server/uhs/uhs-sections";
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

  it("shows each UHS with its patients and sections, only figures", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const device = await uhsDevice(op.id);
    await createUhsSection(db, {
      stationId: device.stationId as string,
      section: { name: "Liegend", places: 4, color: null },
      actor: "anna",
    });
    const ctx = { db, pdb: db, keys: fileKeyStore(keyDir) };
    await createRecord(ctx, device, { kind: "patientenprotokoll" });

    const data = await loadDashboardData(db, await reload(op.id), {
      patientDb: () => db,
    });
    expect(data.uhs).toEqual([
      expect.objectContaining({ name: "UHS 1", patients: 1, entrance: 1 }),
    ]);
    expect(data.uhs[0].sections).toContainEqual({
      name: "Liegend",
      count: 0,
      places: 4,
    });
  });

  it("shows each Bereitstellungsraum with the vehicles standing there", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const nord = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await createStation(db, {
      frameOperationId: op.id,
      name: "BR Süd",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const stay = await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: nord.id,
      arrival: {
        callSign: "Florian 1/44",
        vehicleType: "LF 20",
        organizationalUnitName: "FF Steinheim",
        crew: { leaders: 1, subLeaders: 1, crew: 7 },
        arrivedAt: null,
        contactName: null,
        contactPhone: null,
        note: null,
      },
      actor: "anna",
    });

    const data = await loadDashboardData(db, await reload(op.id));
    expect(data.stagingRooms).toEqual([
      {
        name: "BR Nord",
        vehicles: [
          {
            vehicleId: stay.vehicleId,
            arrivedAt: stay.arrivedAt.toISOString(),
          },
        ],
      },
      { name: "BR Süd", vehicles: [] },
    ]);
    expect(data.vehicles).toEqual([
      expect.objectContaining({
        id: stay.vehicleId,
        stagingRoomName: "BR Nord",
      }),
    ]);
  });

  it("shows the note of the Rahmeneinsatz", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    expect((await loadDashboardData(db, await reload(op.id))).note).toBeNull();
    await saveNote(db, {
      frameOperationId: op.id,
      text: "Kanal 1",
      actor: "anna",
    });
    expect((await loadDashboardData(db, await reload(op.id))).note).toEqual({
      text: "Kanal 1",
      updatedAt: expect.any(String),
      updatedBy: "anna",
    });
  });

  it("shows the Lagekarte as in the main window, without closed Einsatzstellen", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: {
        grundzeichen: "kraftfahrzeug-landgebunden",
        fachaufgabe: "rettungswesen",
        organisation: "hilfsorganisation",
      },
      lat: 48.9,
      lng: 9.2,
    });
    await linkStationSymbol(db, {
      stationId: room.id,
      mapSymbolId: symbol.id,
      actor: "anna",
    });
    const open = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
      site: { lat: 48.91, lng: 9.21 },
    });
    const closed = await createIncident(db, {
      frameOperationId: op.id,
      title: "Erledigt",
      actor: "anna",
      site: { lat: 48.92, lng: 9.22 },
    });
    await closeIncident(db, { id: closed.id, actor: "anna" });
    await createArea(db, {
      frameOperationId: op.id,
      geometry: {
        shape: "circle",
        center: { lat: 48.9, lng: 9.2 },
        radius: 100,
      },
      color: "#ff0000",
      opacity: 0.3,
      label: "Sperrzone",
    });

    const { map } = await loadDashboardData(db, await reload(op.id));
    expect(map.tileUrl).toBe("/kacheln/{source}/{z}/{x}/{y}.png");
    expect(map.symbols.find((s) => s.id === symbol.id)?.stagingRoom).toEqual({
      name: "BR Nord",
      vehicles: 0,
    });
    expect(map.symbols.map((s) => s.incident?.number ?? null)).toEqual(
      expect.arrayContaining([open.number]),
    );
    expect(map.symbols.some((s) => s.incident?.number === closed.number)).toBe(
      false,
    );
    expect(map.areas.map((a) => a.label)).toEqual(["Sperrzone"]);
    expect(map.kmlOverlays).toEqual([]);
    expect(map.imageOverlays).toEqual([]);
  });
});
