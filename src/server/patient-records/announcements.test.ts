import { describe, expect, it } from "vitest";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { assign } from "@/server/helfer/assignments";
import { createHelfer } from "@/server/helfer/helfer";
import { listEntries } from "@/server/journal/journal";
import { createStation } from "@/server/strength/stations";
import { deployForeignVehicleDirect } from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import {
  aHelperDevice,
  aUhs,
  aUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { queuedPushes, subscribe } from "@/test/push";
import {
  ANNOUNCEMENT_NOT_FOUND,
  announceRecord,
  currentAnnouncement,
  listAnnouncements,
  withdrawAnnouncement,
} from "./announcements";
import {
  closeRecord,
  createRecord,
  handOverRecord,
  NOT_WRITABLE,
} from "./records";

async function setup() {
  const db = await freshDb();
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const uhs1 = await aUhs(db, op.id);
  const uhs2 = await aUhs(db, op.id, "UHS 2");
  const rtw = await deployForeignVehicleDirect(db, {
    frameOperationId: op.id,
    vehicle: {
      callSign: "RTW 1/83-1",
      vehicleType: "RTW",
      crew: { leaders: 0, subLeaders: 1, crew: 1 },
    },
    actor: "anna",
  });
  const helper = await aHelperDevice(db, op.id, rtw.id);
  const ctx = testPatientContext(db);
  const record = await createRecord(ctx, helper, {
    kind: "patientenprotokoll",
  });
  return { db, op, uhs1, uhs2, helper, ctx, record };
}

describe("announceRecord", () => {
  it("shows the patient at the UHS with vehicle and arrival, without health data or ETB entry", async () => {
    const { db, op, uhs1, uhs2, helper, ctx, record } = await setup();
    const before = Date.now();

    await announceRecord(ctx, helper, record.id, {
      stationId: uhs1,
      minutes: 10,
    });

    const [announcement] = await listAnnouncements(db, op.id, uhs1);
    expect(announcement).toMatchObject({
      recordId: record.id,
      number: record.number,
      kind: "patientenprotokoll",
      stationId: uhs1,
      source: "RTW 1/83-1",
    });
    const inMinutes =
      ((announcement.expectedAt?.getTime() ?? 0) - before) / 60_000;
    expect(inMinutes).toBeGreaterThanOrEqual(10);
    expect(inMinutes).toBeLessThan(11);
    expect(await listAnnouncements(db, op.id, uhs2)).toEqual([]);
    expect(await currentAnnouncement(db, record.id)).toEqual(announcement);
    expect((await listEntries(db, op.id)).map((e) => e.text)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/angekündigt/)]),
    );
  });

  it("tells the people of the UHS with Benachrichtigungen, without patient data", async () => {
    const { db, op, uhs1, uhs2, helper, ctx, record } = await setup();
    const { id: unit } = (
      await db.query<{ id: string }>(
        `INSERT INTO organizational_units (id, name, kind, abbreviation)
         VALUES (gen_random_uuid(), 'OV Steinheim', 'ortsverein', 'STM')
         RETURNING id`,
      )
    ).rows[0];
    const person = async (firstName: string, stationId: string, n: number) => {
      const { id } = await createHelfer(
        db,
        {
          firstName,
          lastName: "Lang",
          organizationalUnitId: unit,
          email: null,
        },
        "admin",
      );
      await assign(
        db,
        op.id,
        {
          userId: id,
          target: { place: "stelle", stationId },
          function: "uhs-helfer",
        },
        "chef",
      );
      return subscribe(db, id, n);
    };
    const lea = await person("Lea", uhs1, 1);
    await person("Kai", uhs2, 2);
    await db.query("DELETE FROM push_outbox");

    await announceRecord(ctx, helper, record.id, {
      stationId: uhs1,
      minutes: 10,
    });
    await announceRecord(ctx, helper, record.id, { stationId: uhs1 });

    expect(await queuedPushes(db)).toEqual([
      {
        endpoint: lea,
        title: "Patient angekündigt für UHS 1",
        body: "RTW 1/83-1 · in etwa 10 min",
        url: "/h",
        tag: `ankuendigung-${record.id}`,
        urgent: true,
      },
      expect.objectContaining({ endpoint: lea, body: "RTW 1/83-1" }),
    ]);
  });

  it("names the vehicle of the helper and takes no arrival time", async () => {
    const { db, op, uhs1, ctx } = await setup();
    const helper = await aHelperDevice(db, op.id);
    const record = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
    });

    await announceRecord(ctx, helper, record.id, { stationId: uhs1 });

    expect(await listAnnouncements(db, op.id)).toMatchObject([
      { source: helper.vehicle?.callSign, expectedAt: null },
    ]);
  });

  it("replaces an earlier announcement of the same record", async () => {
    const { db, op, uhs1, uhs2, helper, ctx, record } = await setup();
    await announceRecord(ctx, helper, record.id, { stationId: uhs1 });

    await announceRecord(ctx, helper, record.id, { stationId: uhs2 });

    expect(
      (await listAnnouncements(db, op.id)).map((a) => a.stationId),
    ).toEqual([uhs2]);
  });

  it("ends by itself with the handover or the close", async () => {
    const { db, op, uhs1, helper, ctx, record } = await setup();
    await announceRecord(ctx, helper, record.id, { stationId: uhs1 });
    await handOverRecord(ctx, helper, record.id, uhs1);
    expect(await listAnnouncements(db, op.id)).toEqual([]);

    const other = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
    });
    await announceRecord(ctx, helper, other.id, { stationId: uhs1 });
    await closeRecord(ctx, helper, other.id, {
      closure: "ohne-patientenkontakt",
    });
    expect(await listAnnouncements(db, op.id)).toEqual([]);
    expect(await currentAnnouncement(db, other.id)).toBeNull();
  });

  it("refuses a UHS device, a record the helper does not hold, a Stelle that is no UHS and a bad time", async () => {
    const { db, op, uhs1, helper, ctx, record } = await setup();
    const uhs = await aUhsDevice(db, uhs1);
    const posten = await createStation(db, {
      frameOperationId: op.id,
      name: "Posten",
      kind: "stelle",
      author: "anna",
    });
    const other = await aHelperDevice(db, op.id);

    await expect(
      announceRecord(ctx, uhs, record.id, { stationId: uhs1 }),
    ).rejects.toThrow(NOT_WRITABLE);
    await expect(
      announceRecord(ctx, other, record.id, { stationId: uhs1 }),
    ).rejects.toThrow("Patientenprotokoll nicht gefunden.");
    await expect(
      announceRecord(ctx, helper, record.id, { stationId: posten.id }),
    ).rejects.toThrow("Stelle nicht gefunden.");
    for (const minutes of [-1, 2.5, 241, "10"]) {
      await expect(
        announceRecord(ctx, helper, record.id, { stationId: uhs1, minutes }),
      ).rejects.toThrow("Eintreffen in 0 bis 240 Minuten angeben.");
    }
    expect(await listAnnouncements(db, op.id)).toEqual([]);
  });

  it("cannot be changed or deleted afterwards", async () => {
    const { db, uhs1, helper, ctx, record } = await setup();
    await announceRecord(ctx, helper, record.id, { stationId: uhs1 });
    for (const sql of [
      "UPDATE patient.record_announcements SET source = 'x'",
      "DELETE FROM patient.record_announcements",
    ]) {
      await expect(db.query(sql)).rejects.toThrow();
    }
  });
});

describe("withdrawAnnouncement", () => {
  it("takes the patient off the UHS and says so when there is nothing to withdraw", async () => {
    const { db, op, uhs1, helper, ctx, record } = await setup();
    await announceRecord(ctx, helper, record.id, { stationId: uhs1 });

    await withdrawAnnouncement(ctx, helper, record.id);

    expect(await listAnnouncements(db, op.id)).toEqual([]);
    await expect(withdrawAnnouncement(ctx, helper, record.id)).rejects.toThrow(
      ANNOUNCEMENT_NOT_FOUND,
    );
  });
});
