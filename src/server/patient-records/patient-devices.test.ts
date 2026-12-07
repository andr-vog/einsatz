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
  aHelperAccount,
  aHelperDevice,
  aUhsAccount,
} from "@/test/patient-device";
import {
  accountPatientDevice,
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

describe("Helfergeräte am Konto", () => {
  it("gives a helper on a vehicle a device at their account, without a code", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const rtw = await deployRtw(db, op.id);
    const { userId } = await aHelperAccount(db, op.id, rtw.id);

    const device = await accountPatientDevice(db, userId);

    expect(device).toMatchObject({
      kind: "helfer",
      frameOperationId: op.id,
      number: 1,
      holderName: "Max Muster",
      locked: false,
      viaAccount: true,
      vehicle: { id: rtw.id, callSign: "RTW 1/83-1", incidentId: null },
    });
    expect(device && deviceLabel(device)).toBe("Max Muster · RTW 1/83-1");
    expect(device && deviceActor(device)).toBe("Max Muster · RTW 1/83-1");
    expect((await accountPatientDevice(db, userId))?.id).toBe(device?.id);
    expect(
      (await listLogEntries(db, op.id)).filter((e) =>
        e.text.includes("über das eigene Konto"),
      ),
    ).toHaveLength(1);
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toContain(
      "Max Muster erfasst Patienten auf „RTW 1/83-1“ über das eigene Konto",
    );
    // Die Geräteliste der Führung zeigt nur Geräte mit QR-Code.
    expect(await listPatientDevices(db, op.id)).toEqual([]);
  });

  it("follows the alarm of the vehicle to an incident", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const rtw = await deployRtw(db, op.id);
    const { userId } = await aHelperAccount(db, op.id, rtw.id);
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
    expect((await accountPatientDevice(db, userId))?.vehicle?.incidentId).toBe(
      incident.id,
    );
  });

  it("ends access with the assignment, a released vehicle or a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const a = await aHelperAccount(db, op.id);
    const b = await aHelperAccount(db, op.id, null, "Eva Muster");
    const c = await aHelperAccount(db, op.id, null, "Ole Muster");
    expect(await accountPatientDevice(db, a.userId)).not.toBeNull();

    await db.query(
      "UPDATE assignments SET ended_at = now(), ended_by = 'chef' WHERE user_id = $1",
      [a.userId],
    );
    await releaseVehicle(db, { id: b.vehicleId, actor: "anna" });
    expect(await accountPatientDevice(db, a.userId)).toBeNull();
    expect(await accountPatientDevice(db, b.userId)).toBeNull();
    expect(await accountPatientDevice(db, c.userId)).not.toBeNull();

    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    expect(await accountPatientDevice(db, c.userId)).toBeNull();
  });

  it("gives a new device on another vehicle and numbers them per Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const a = await aHelperAccount(db, op.id);
    const first = await accountPatientDevice(db, a.userId);
    const rtw = await deployRtw(db, op.id);
    await db.query(
      "UPDATE assignments SET frame_operation_vehicle_id = $2 WHERE user_id = $1",
      [a.userId, rtw.id],
    );

    const second = await accountPatientDevice(db, a.userId);

    expect(second?.id).not.toBe(first?.id);
    expect(second).toMatchObject({ number: 2, vehicle: { id: rtw.id } });
    const other = await aHelperAccount(db, op.id, rtw.id, "Eva Muster");
    expect((await accountPatientDevice(db, other.userId))?.number).toBe(3);
  });

  it("is not found by a cookie and cannot be signed in with a code", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const device = await aHelperDevice(db, op.id);
    await db.query(
      `UPDATE patient_devices SET session_hash = encode(sha256('tok'), 'hex')
        WHERE id = $1`,
      [device.id],
    );
    expect(await findPatientDevice(db, "tok")).toBeNull();
    await expect(
      signOutPatientDevice(db, {
        deviceId: device.id,
        frameOperationId: op.id,
        actor: "chef",
      }),
    ).rejects.toThrow("Gerät nicht gefunden.");
    await db.query(
      `INSERT INTO patient_devices (id, frame_operation_id, kind, code_hash,
         code_expires_at, created_at, created_by)
       VALUES (gen_random_uuid(), $1, 'helfer', encode(sha256('alt'), 'hex'),
         now() + interval '1 hour', now(), 'chef')`,
      [op.id],
    );
    expect(await patientCodeInfo(db, "alt")).toBeNull();
    await expect(
      redeemPatientCode(db, { code: "alt", holderName: "Max" }),
    ).rejects.toThrow(INVALID_PATIENT_CODE);
  });
});

describe("UHS über das Konto", () => {
  it("gives a UHS-Helfer a device of the UHS without lock, numbered with its tablets", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    await uhsDevice(db, uhs.id);
    const { userId } = await aUhsAccount(db, op.id, uhs.id);

    const device = await accountPatientDevice(db, userId);

    expect(device).toMatchObject({
      kind: "uhs",
      stationId: uhs.id,
      stationName: "UHS 1",
      number: 2,
      locked: false,
      operator: null,
      holderName: "Max Muster",
      viaAccount: true,
      uhsHelper: true,
      needsSecondFactor: false,
      vehicle: null,
    });
    expect(device && deviceLabel(device)).toBe("UHS 1 · Max Muster");
    expect(device && deviceActor(device)).toBe("UHS 1 · Max Muster");
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toContain(
      "Max Muster arbeitet als UHS-Helfer in „UHS 1“ über das eigene Konto",
    );
    expect((await listPatientDevices(db, op.id)).map((d) => d.number)).toEqual([
      1,
    ]);
  });

  it("asks the UHS-Leitung for a second factor, and follows a change of function", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const { userId } = await aUhsAccount(db, op.id, uhs.id, { lead: true });

    const lead = await accountPatientDevice(db, userId);
    expect(lead).toMatchObject({ uhsHelper: false, needsSecondFactor: true });

    await db.query("UPDATE assignments SET function = 'uhs-helfer'");
    expect(await accountPatientDevice(db, userId)).toMatchObject({
      id: lead?.id,
      uhsHelper: true,
      needsSecondFactor: false,
    });
  });

  it("keeps account devices out of the sign-out of all tablets of a UHS", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const { userId } = await aUhsAccount(db, op.id, uhs.id);
    const device = await accountPatientDevice(db, userId);

    await signOutUhsDevices(db, { stationId: uhs.id, actor: "chef" });

    expect((await accountPatientDevice(db, userId))?.id).toBe(device?.id);
  });

  it("ends with the assignment to the UHS", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const { userId } = await aUhsAccount(db, op.id, uhs.id);
    expect(await accountPatientDevice(db, userId)).not.toBeNull();
    await db.query(
      "UPDATE assignments SET ended_at = now(), ended_by = 'chef'",
    );
    expect(await accountPatientDevice(db, userId)).toBeNull();
  });
});

describe("signOutPatientDevice", () => {
  it("signs out a single device of its Rahmeneinsatz only", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const other = await createFrameOperation(db, { name: "Fest" });
    const token = await uhsDevice(db, uhs.id);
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
      "UHS-Gerät 1 von „UHS 1“ abgemeldet",
    );
  });
});

describe("findPatientDevice and listPatientDevices", () => {
  it("counts a look-up as use only when asked, so live updates keep no device signed in", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    const signedIn = new Date();
    const token = await uhsDevice(db, uhs.id, signedIn);
    const other = await uhsDevice(db, uhs.id, signedIn);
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
    const second = await uhsDevice(db, uhs.id);

    expect(
      (await listPatientDevices(db, op.id)).map((d) => [d.kind, d.number]),
    ).toEqual([
      ["uhs", 1],
      ["uhs", 2],
    ]);
    const idle = new Date(Date.now() + PATIENT_DEVICE_IDLE_LIMIT_MS + 60_000);
    expect(await findPatientDevice(db, token, idle)).toBeNull();
    expect(await listPatientDevices(db, op.id, idle)).toEqual([]);

    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    expect(await findPatientDevice(db, second)).toBeNull();
    expect(await findPatientDevice(db, "unbekannt")).toBeNull();
  });
});
