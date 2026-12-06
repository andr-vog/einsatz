import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { backdateClosing } from "@/test/closing";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { findPatientDevice, type PatientDevice } from "./patient-devices";
import { createRecord, type PatientContext, saveRecordValues } from "./records";
import {
  purgeExpiredRecords,
  RETENTION_INTERVAL_MS,
  startPatientRetention,
  stopPatientRetention,
} from "./retention";

/** Ein Rahmeneinsatz mit einem Protokoll, beendet vor `closedAgo` (SQL-Intervall). */
async function closedWithRecord(
  db: Db,
  ctx: PatientContext,
  name: string,
  closedAgo: string,
) {
  const op = await createFrameOperation(db, { name });
  const device = (await findPatientDevice(
    db,
    await signInUhsDevice(db, await aUhs(db, op.id)),
  )) as PatientDevice;
  const { id } = await createRecord(ctx, device, {
    kind: "einfaches-ereignis",
  });
  await saveRecordValues(ctx, device, id, [
    { key: "befund.notfallsituation", value: "Pflaster", base: null },
  ]);
  // Eine Ankündigung geht mit dem Protokoll.
  await db.query(
    `INSERT INTO patient.record_announcements
       (id, record_id, station_id, source, announced_by)
     VALUES (gen_random_uuid(), $1, $2, 'RTW 1', 'Helfer 1')`,
    [id, device.stationId],
  );
  await db.query(
    "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
    [op.id],
  );
  await backdateClosing(db, op.id, closedAgo);
  return { op, recordId: id };
}

const recordCount = async (db: Db, frameOperationId: string) =>
  (
    await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM patient.records WHERE frame_operation_id = $1",
      [frameOperationId],
    )
  ).rows[0].n;

describe("purgeExpiredRecords", () => {
  it("deletes the records 10 years after the end of their Rahmeneinsatz, destroys its key and notes it without contents", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    const old = await closedWithRecord(db, ctx, "Alt", "10 years 1 day");
    const recent = await closedWithRecord(db, ctx, "Neu", "9 years 364 days");

    expect(await purgeExpiredRecords(ctx)).toEqual([
      { frameOperationId: old.op.id, records: 1 },
    ]);

    expect(await recordCount(db, old.op.id)).toBe(0);
    expect(await recordCount(db, recent.op.id)).toBe(1);
    await expect(ctx.keys.get(old.op.id, 1)).rejects.toThrow(/vernichtet/);
    await expect(ctx.keys.get(recent.op.id, 1)).resolves.toBeInstanceOf(Buffer);
    expect(
      (await listLogEntries(db, old.op.id))
        .filter((e) => e.kind === "patientenprotokolle-gelöscht")
        .map((e) => [e.actor, e.text]),
    ).toEqual([
      [
        null,
        "1 Patientenprotokoll nach Ablauf der Aufbewahrung gelöscht, Schlüssel vernichtet",
      ],
    ]);
  });

  it("notes nothing more on a later run, but destroys a key left over", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    const old = await closedWithRecord(db, ctx, "Alt", "11 years");
    await purgeExpiredRecords(ctx);
    // Ein Schlüssel, der etwa aus einer Sicherung des Volumes zurückkam.
    await ctx.keys.current(old.op.id);

    expect(await purgeExpiredRecords(ctx)).toEqual([
      { frameOperationId: old.op.id, records: 0 },
    ]);
    await expect(ctx.keys.get(old.op.id, 1)).rejects.toThrow(/vernichtet/);
    expect(
      (await listLogEntries(db, old.op.id)).filter(
        (e) => e.kind === "patientenprotokolle-gelöscht",
      ),
    ).toHaveLength(1);
  });
});

describe("startPatientRetention", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    stopPatientRetention();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("runs at once and then once a day, one schedule however often started", async () => {
    const run = vi.fn(async () => {});
    startPatientRetention(run);
    startPatientRetention(run);
    expect(run).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(RETENTION_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("logs a failed run and tries again the next day", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("weg"))
      .mockResolvedValue();
    startPatientRetention(run);
    await vi.advanceTimersByTimeAsync(0);
    expect(error).toHaveBeenCalledWith(
      "Abgelaufene Patientenprotokolle nicht gelöscht:",
      expect.any(Error),
    );

    await vi.advanceTimersByTimeAsync(RETENTION_INTERVAL_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
