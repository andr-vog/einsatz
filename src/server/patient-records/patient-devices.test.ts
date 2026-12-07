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
import { aHelperAccount, aUhsAccount, aUhsTablet } from "@/test/patient-device";
import {
  accountPatientDevice,
  deviceActor,
  deviceLabel,
  hasDevicePin,
  keepTabletUnlocked,
  lockTablet,
  PIN_MAX_FAILURES,
  setDevicePin,
  TABLET_BLOCKED,
  tabletOperators,
  tabletPatientDevice,
  UHS_LOCK_AFTER_MS,
  unlockTablet,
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
});

describe("UHS über das Konto", () => {
  it("gives a UHS-Helfer a device of the UHS without lock, numbered with its tablets", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const tablet = await aUhsTablet(db, op.id, uhs.id);
    await tabletPatientDevice(db, tablet.userId);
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

describe("UHS-Tablet als Funktionskonto", () => {
  async function tabletSetup() {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const lead = await aUhsAccount(db, op.id, uhs.id, {
      lead: true,
      name: "Ute Leitung",
    });
    const helper = await aUhsAccount(db, op.id, uhs.id, { name: "Max Muster" });
    await setDevicePin(db, lead.userId, "4711");
    const tablet = await aUhsTablet(db, op.id, uhs.id, "UHS-Tablet-1");
    const device = await tabletPatientDevice(db, tablet.userId);
    if (!device) throw new Error("kein Tablet");
    return { db, op, uhs, lead, helper, tablet, device };
  }

  it("works in its UHS, locked until someone of the UHS unlocks it", async () => {
    const { db, op, device } = await tabletSetup();
    expect(device).toMatchObject({
      kind: "uhs",
      stationName: "UHS 1",
      holderName: "UHS-Tablet-1",
      tablet: true,
      viaAccount: false,
      locked: true,
      operator: null,
    });
    expect(deviceLabel(device)).toBe("UHS 1 · UHS-Tablet-1");
    expect(await tabletOperators(db, device)).toEqual([
      { userId: expect.any(String), name: "Max Muster", hasPin: false },
      { userId: expect.any(String), name: "Ute Leitung", hasPin: true },
    ]);
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toContain(
      "UHS-Tablet „UHS-Tablet-1“ arbeitet in „UHS 1“",
    );
  });

  it("unlocks with the name and Tablet-PIN of the person, whose function counts", async () => {
    const { db, lead, helper, tablet, device } = await tabletSetup();
    await unlockTablet(db, { device, userId: lead.userId, pin: "4711" });

    const open = await tabletPatientDevice(db, tablet.userId);
    expect(open).toMatchObject({
      locked: false,
      operator: "Ute Leitung",
      uhsHelper: false,
    });
    expect(open && deviceActor(open)).toBe(
      "UHS 1 · UHS-Tablet-1 · Ute Leitung",
    );

    await setDevicePin(db, helper.userId, "1234");
    await lockTablet(db, device.id);
    await unlockTablet(db, { device, userId: helper.userId, pin: "1234" });
    expect(await tabletPatientDevice(db, tablet.userId)).toMatchObject({
      operator: "Max Muster",
      uhsHelper: true,
    });
  });

  it("locks after the idle time, and when the person leaves the UHS", async () => {
    const { db, lead, tablet, device } = await tabletSetup();
    const now = new Date();
    await unlockTablet(db, { device, userId: lead.userId, pin: "4711", now });
    await keepTabletUnlocked(db, device.id, now);
    expect(
      await tabletPatientDevice(
        db,
        tablet.userId,
        new Date(now.getTime() + UHS_LOCK_AFTER_MS + 1),
      ),
    ).toMatchObject({ locked: true });

    await db.query(
      "UPDATE assignments SET ended_at = now(), ended_by = 'chef' WHERE user_id = $1",
      [lead.userId],
    );
    expect(await tabletPatientDevice(db, tablet.userId)).toMatchObject({
      locked: true,
      operator: null,
    });
  });

  it("refuses someone not in the UHS, and someone without a Tablet-PIN", async () => {
    const { db, op, helper, device } = await tabletSetup();
    const other = await aHelperAccount(db, op.id);
    await expect(
      unlockTablet(db, { device, userId: other.userId, pin: "4711" }),
    ).rejects.toThrow("nicht (mehr) in diese UHS eingeteilt");
    await expect(
      unlockTablet(db, { device, userId: helper.userId, pin: "4711" }),
    ).rejects.toThrow(
      "Max Muster hat noch keine Tablet-PIN. Sie lässt sich unter „Konto“ setzen.",
    );
  });

  it("ends its allocation after too many wrong PINs", async () => {
    const { db, op, lead, tablet, device } = await tabletSetup();
    for (let i = 1; i < PIN_MAX_FAILURES; i++) {
      await expect(
        unlockTablet(db, { device, userId: lead.userId, pin: "0000" }),
      ).rejects.toThrow("Die PIN stimmt nicht.");
    }
    await expect(
      unlockTablet(db, { device, userId: lead.userId, pin: "0000" }),
    ).rejects.toThrow(TABLET_BLOCKED);

    expect(await tabletPatientDevice(db, tablet.userId)).toBeNull();
    expect((await listLogEntries(db, op.id)).at(-1)?.text).toBe(
      `UHS-Tablet „UHS-Tablet-1“ nach ${PIN_MAX_FAILURES} falschen PINs nicht mehr zugeteilt`,
    );
  });

  it("has no device without an allocation to a UHS", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const tablet = await aUhsTablet(db, op.id, null);
    expect(await tabletPatientDevice(db, tablet.userId)).toBeNull();
  });

  it("keeps the Tablet-PIN as a hash, four to eight digits", async () => {
    const db = await freshDb();
    const { userId } = await aHelperAccount(db, (await setup(db)).op.id);
    await expect(setDevicePin(db, userId, "12")).rejects.toThrow(
      "Die PIN hat vier bis acht Ziffern.",
    );
    expect(await hasDevicePin(db, userId)).toBe(false);
    await setDevicePin(db, userId, "4711");
    expect(await hasDevicePin(db, userId)).toBe(true);
    const { rows } = await db.query<{ device_pin_hash: string }>(
      "SELECT device_pin_hash FROM users WHERE id = $1",
      [userId],
    );
    expect(rows[0].device_pin_hash).not.toContain("4711");
  });
});
