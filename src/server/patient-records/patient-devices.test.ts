import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createIncident } from "@/server/incidents/incidents";
import { createStation } from "@/server/strength/stations";
import {
  assignVehicle,
  deployForeignVehicleDirect,
  releaseVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import {
  createHelperCode,
  createUhsCode,
  deviceActor,
  deviceLabel,
  findPatientDevice,
  INVALID_PATIENT_CODE,
  keepUhsDeviceUnlocked,
  listPatientDevices,
  lockUhsDevice,
  PATIENT_CODE_TTL_MS,
  PATIENT_DEVICE_IDLE_LIMIT_MS,
  PATIENT_DEVICE_SIGNED_OUT,
  PIN_MAX_FAILURES,
  patientCodeInfo,
  redeemPatientCode,
  signOutPatientDevice,
  signOutUhsDevices,
  UHS_LOCK_AFTER_MS,
  unlockUhsDevice,
} from "./patient-devices";

async function setup(db: Db) {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const uhs = await createStation(db, {
    frameOperationId: op.id,
    name: "UHS 1",
    kind: "uhs",
    author: "anna",
  });
  return { op, uhs };
}

async function deployRtw(db: Db, frameOperationId: string) {
  return deployForeignVehicleDirect(db, {
    frameOperationId,
    vehicle: {
      callSign: "RTW 1/83-1",
      vehicleType: "RTW",
      organizationalUnitName: null,
      crew: { leaders: 0, subLeaders: 1, crew: 1 },
    },
    actor: "anna",
  });
}

async function uhsDevice(db: Db, stationId: string, now = new Date()) {
  const { code } = await createUhsCode(db, { stationId, actor: "chef", now });
  const { token } = await redeemPatientCode(db, { code, pin: "4711", now });
  return token;
}

async function helperDevice(
  db: Db,
  frameOperationId: string,
  name = "Max Muster",
) {
  const { code } = await createHelperCode(db, {
    frameOperationId,
    stationId: null,
    actor: "chef",
  });
  const { token } = await redeemPatientCode(db, { code, holderName: name });
  return token;
}

describe("UHS-Geräte", () => {
  it("signs in one tablet per code with a PIN, numbered per UHS, and starts locked", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const { code } = await createUhsCode(db, {
      stationId: uhs.id,
      actor: "chef",
    });
    expect(await patientCodeInfo(db, code)).toEqual({
      kind: "uhs",
      stationName: "UHS 1",
      vehicleCallSign: null,
      frameOperationName: "Stadtlauf",
    });

    const { token, frameOperationId } = await redeemPatientCode(db, {
      code,
      pin: "4711",
    });

    expect(frameOperationId).toBe(op.id);
    const device = await findPatientDevice(db, token);
    expect(device).toMatchObject({
      kind: "uhs",
      stationId: uhs.id,
      stationName: "UHS 1",
      number: 1,
      locked: true,
      operator: null,
    });
    await expect(redeemPatientCode(db, { code, pin: "4711" })).rejects.toThrow(
      INVALID_PATIENT_CODE,
    );
    const second = await findPatientDevice(db, await uhsDevice(db, uhs.id));
    expect(second?.number).toBe(2);
  });

  it("refuses a PIN that is not four to eight digits, and keeps the code", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const { code } = await createUhsCode(db, {
      stationId: uhs.id,
      actor: "chef",
    });
    for (const pin of [undefined, "123", "123456789", "12a4"]) {
      await expect(redeemPatientCode(db, { code, pin })).rejects.toThrow(
        /vier bis acht Ziffern/,
      );
    }
    await redeemPatientCode(db, { code, pin: "1234" });
  });

  it("gives codes only for a UHS, and lets a new code replace an unredeemed one", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const stelle = await createStation(db, {
      frameOperationId: op.id,
      name: "Posten",
      kind: "stelle",
      author: "anna",
    });
    await expect(
      createUhsCode(db, { stationId: stelle.id, actor: "chef" }),
    ).rejects.toThrow(/nur für eine UHS/);
    const first = await createUhsCode(db, { stationId: uhs.id, actor: "chef" });
    await createUhsCode(db, { stationId: uhs.id, actor: "chef" });
    expect(await patientCodeInfo(db, first.code)).toBeNull();
  });

  it("lets a code expire after its time", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const now = new Date("2026-12-05T10:00:00Z");
    const { code } = await createUhsCode(db, {
      stationId: uhs.id,
      actor: "chef",
      now,
    });
    const later = new Date(now.getTime() + PATIENT_CODE_TTL_MS + 1);
    await expect(
      redeemPatientCode(db, { code, pin: "4711", now: later }),
    ).rejects.toThrow(INVALID_PATIENT_CODE);
  });

  it("unlocks with the PIN and a name, keeps unlocked while used and locks after a pause", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const now = new Date();
    const token = await uhsDevice(db, uhs.id, now);
    const device = await findPatientDevice(db, token, now);
    if (!device) throw new Error("kein Gerät");

    await unlockUhsDevice(db, {
      deviceId: device.id,
      pin: "4711",
      operator: " Anna ",
      now,
    });

    const unlocked = await findPatientDevice(db, token, now);
    expect(unlocked).toMatchObject({ locked: false, operator: "Anna" });
    expect(unlocked && deviceActor(unlocked)).toBe(
      "UHS 1 · UHS-Gerät 1 · Anna",
    );
    expect(unlocked && deviceLabel(unlocked)).toBe("UHS 1 · UHS-Gerät 1");

    const soon = new Date(now.getTime() + UHS_LOCK_AFTER_MS - 1000);
    await keepUhsDeviceUnlocked(db, device.id, soon);
    const later = new Date(now.getTime() + UHS_LOCK_AFTER_MS + 1000);
    expect((await findPatientDevice(db, token, later))?.locked).toBe(false);
    const afterPause = new Date(soon.getTime() + UHS_LOCK_AFTER_MS + 1);
    expect((await findPatientDevice(db, token, afterPause))?.locked).toBe(true);
    await keepUhsDeviceUnlocked(db, device.id, afterPause);
    expect((await findPatientDevice(db, token, afterPause))?.locked).toBe(true);
  });

  it("locks at once on request and forgets who operated it", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const token = await uhsDevice(db, uhs.id);
    const device = await findPatientDevice(db, token);
    if (!device) throw new Error("kein Gerät");
    await unlockUhsDevice(db, {
      deviceId: device.id,
      pin: "4711",
      operator: "Anna",
    });

    await lockUhsDevice(db, device.id);

    expect(await findPatientDevice(db, token)).toMatchObject({
      locked: true,
      operator: null,
    });
  });

  it("refuses a wrong PIN or no name, and signs the tablet out after too many wrong PINs", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const token = await uhsDevice(db, uhs.id);
    const device = await findPatientDevice(db, token);
    if (!device) throw new Error("kein Gerät");
    await expect(
      unlockUhsDevice(db, { deviceId: device.id, pin: "4711", operator: " " }),
    ).rejects.toThrow(/Der Name fehlt/);
    for (let i = 1; i < PIN_MAX_FAILURES; i++) {
      await expect(
        unlockUhsDevice(db, {
          deviceId: device.id,
          pin: "0000",
          operator: "Anna",
        }),
      ).rejects.toThrow("Die PIN stimmt nicht.");
    }
    await expect(
      unlockUhsDevice(db, { deviceId: device.id, pin: "0000", operator: "x" }),
    ).rejects.toThrow(PATIENT_DEVICE_SIGNED_OUT);

    expect(await findPatientDevice(db, token)).toBeNull();
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toContain(
      `UHS-Gerät 1 von „UHS 1“ nach ${PIN_MAX_FAILURES} falschen PINs abgemeldet`,
    );
  });

  it("resets the count of wrong PINs after a right one", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const token = await uhsDevice(db, uhs.id);
    const device = await findPatientDevice(db, token);
    if (!device) throw new Error("kein Gerät");
    const tryPin = (pin: string) =>
      unlockUhsDevice(db, { deviceId: device.id, pin, operator: "Anna" });
    for (let i = 1; i < PIN_MAX_FAILURES; i++) {
      await expect(tryPin("0000")).rejects.toThrow();
    }
    await tryPin("4711");
    await expect(tryPin("0000")).rejects.toThrow("Die PIN stimmt nicht.");
    expect(await findPatientDevice(db, token)).not.toBeNull();
  });

  it("signs out all tablets of a UHS and its open code", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const token = await uhsDevice(db, uhs.id);
    const { code } = await createUhsCode(db, {
      stationId: uhs.id,
      actor: "chef",
    });

    expect(
      await signOutUhsDevices(db, { stationId: uhs.id, actor: "chef" }),
    ).toBe(op.id);

    expect(await findPatientDevice(db, token)).toBeNull();
    expect(await patientCodeInfo(db, code)).toBeNull();
    expect((await listLogEntries(db, op.id)).map((e) => e.kind)).toEqual(
      expect.arrayContaining([
        "uhs-code-erzeugt",
        "patientengerät-angemeldet",
        "patientengerät-abgemeldet",
      ]),
    );
  });
});

describe("Helfergeräte", () => {
  it("signs in a helper with their name, numbered per Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const { code } = await createHelperCode(db, {
      frameOperationId: op.id,
      stationId: uhs.id,
      actor: "UHS 1 · UHS-Gerät 1 · Anna",
    });
    expect(await patientCodeInfo(db, code)).toEqual({
      kind: "helfer",
      stationName: null,
      vehicleCallSign: null,
      frameOperationName: "Stadtlauf",
    });
    await expect(
      redeemPatientCode(db, { code, holderName: "  " }),
    ).rejects.toThrow(/Name des Helfers fehlt/);

    const { token } = await redeemPatientCode(db, {
      code,
      holderName: "Max Muster",
    });
    const device = await findPatientDevice(db, token);

    expect(device).toMatchObject({
      kind: "helfer",
      stationId: uhs.id,
      number: 1,
      holderName: "Max Muster",
      locked: false,
      vehicle: null,
    });
    expect(device && deviceActor(device)).toBe("Helfer 1 · Max Muster");
    expect(device && deviceLabel(device)).toBe("Helfer 1 · Max Muster");
    const second = await findPatientDevice(
      db,
      await helperDevice(db, op.id, "Eva"),
    );
    expect(second?.number).toBe(2);
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toEqual(
      expect.arrayContaining([
        "QR-Code für ein Helfergerät von „UHS 1“ erzeugt",
        "Helfergerät 1 (Max Muster) angemeldet",
      ]),
    );
  });

  it("assigns a helper to a deployed vehicle and follows its alarm to an incident", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const rtw = await deployRtw(db, op.id);
    const { code } = await createHelperCode(db, {
      frameOperationId: op.id,
      stationId: null,
      vehicleId: rtw.id,
      actor: "chef",
    });
    expect(await patientCodeInfo(db, code)).toMatchObject({
      kind: "helfer",
      vehicleCallSign: "RTW 1/83-1",
    });
    const { token } = await redeemPatientCode(db, {
      code,
      holderName: "Max Muster",
    });

    const device = await findPatientDevice(db, token);
    expect(device?.vehicle).toEqual({
      id: rtw.id,
      callSign: "RTW 1/83-1",
      incidentId: null,
    });
    expect(device && deviceLabel(device)).toBe(
      "Helfer 1 · Max Muster · RTW 1/83-1",
    );

    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer gestürzt",
      actor: "anna",
    });
    await assignVehicle(db, {
      id: rtw.id,
      incidentId: incident.id,
      actor: "anna",
    });
    expect((await findPatientDevice(db, token))?.vehicle?.incidentId).toBe(
      incident.id,
    );
    expect((await listPatientDevices(db, op.id))[0]).toMatchObject({
      holderName: "Max Muster",
      vehicleCallSign: "RTW 1/83-1",
    });
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toEqual(
      expect.arrayContaining([
        "QR-Code für ein Helfergerät auf „RTW 1/83-1“ von der Führung erzeugt",
        "Helfergerät 1 (Max Muster, RTW 1/83-1) angemeldet",
      ]),
    );
  });

  it("assigns only vehicles deployed in the same Rahmeneinsatz, and only by the Führung", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const other = await createFrameOperation(db, { name: "Anders" });
    const foreign = await deployRtw(db, other.id);
    await expect(
      createHelperCode(db, {
        frameOperationId: op.id,
        stationId: null,
        vehicleId: foreign.id,
        actor: "chef",
      }),
    ).rejects.toThrow("Fahrzeug nicht gefunden.");
    const rtw = await deployRtw(db, op.id);
    await expect(
      createHelperCode(db, {
        frameOperationId: op.id,
        stationId: uhs.id,
        vehicleId: rtw.id,
        actor: "UHS 1",
      }),
    ).rejects.toThrow(/nur die Führung/);
    await releaseVehicle(db, { id: rtw.id, actor: "anna" });
    await expect(
      createHelperCode(db, {
        frameOperationId: op.id,
        stationId: null,
        vehicleId: rtw.id,
        actor: "chef",
      }),
    ).rejects.toThrow("Fahrzeug nicht gefunden.");
  });

  it("keeps several helper codes valid side by side", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const a = await createHelperCode(db, {
      frameOperationId: op.id,
      stationId: null,
      actor: "chef",
    });
    const b = await createHelperCode(db, {
      frameOperationId: op.id,
      stationId: null,
      actor: "chef",
    });
    expect(await patientCodeInfo(db, a.code)).not.toBeNull();
    expect(await patientCodeInfo(db, b.code)).not.toBeNull();
  });

  it("refuses a UHS of another Rahmeneinsatz as issuer", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const other = await createFrameOperation(db, { name: "Fest" });
    await expect(
      createHelperCode(db, {
        frameOperationId: other.id,
        stationId: uhs.id,
        actor: "chef",
      }),
    ).rejects.toThrow("Stelle nicht gefunden.");
  });

  it("signs out a single device of its Rahmeneinsatz only", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const other = await createFrameOperation(db, { name: "Fest" });
    const token = await helperDevice(db, op.id);
    const device = await findPatientDevice(db, token);
    if (!device) throw new Error("kein Gerät");
    await expect(
      signOutPatientDevice(db, {
        deviceId: device.id,
        frameOperationId: other.id,
        actor: "chef",
      }),
    ).rejects.toThrow("Gerät nicht gefunden.");

    await signOutPatientDevice(db, {
      deviceId: device.id,
      frameOperationId: op.id,
      actor: "chef",
    });

    expect(await findPatientDevice(db, token)).toBeNull();
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toContain(
      "Helfergerät 1 (Max Muster) abgemeldet",
    );
  });
});

describe("findPatientDevice and listPatientDevices", () => {
  it("counts a look-up as use only when asked, so live updates keep no device signed in", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const token = await helperDevice(db, op.id);
    const other = await helperDevice(db, op.id, "Erika Muster");
    const signedIn = new Date();
    const later = (ms: number) => new Date(signedIn.getTime() + ms);

    // Live-Verbindung und automatisches Neuladen: kein Lebenszeichen.
    expect(
      await findPatientDevice(db, token, later(60 * 60_000), { use: false }),
    ).not.toBeNull();
    expect(
      await findPatientDevice(db, token, later(PATIENT_DEVICE_IDLE_LIMIT_MS), {
        use: false,
      }),
    ).toBeNull();

    // Eine Bedienung dagegen hält es angemeldet.
    expect(
      await findPatientDevice(db, other, later(60 * 60_000)),
    ).not.toBeNull();
    expect(
      await findPatientDevice(db, other, later(PATIENT_DEVICE_IDLE_LIMIT_MS)),
    ).not.toBeNull();
  });

  it("forget devices of a closed Rahmeneinsatz and long unused ones", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const now = new Date();
    const token = await uhsDevice(db, uhs.id, now);
    const helper = await helperDevice(db, op.id);

    expect(
      (await listPatientDevices(db, op.id)).map((d) => [d.kind, d.number]),
    ).toEqual([
      ["uhs", 1],
      ["helfer", 1],
    ]);
    const idle = new Date(Date.now() + PATIENT_DEVICE_IDLE_LIMIT_MS + 60_000);
    expect(await findPatientDevice(db, token, idle)).toBeNull();
    expect(await listPatientDevices(db, op.id, idle)).toEqual([]);

    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    expect(await findPatientDevice(db, helper)).toBeNull();
    expect(await findPatientDevice(db, "unbekannt")).toBeNull();
  });
});
