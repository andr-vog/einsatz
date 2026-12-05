import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { listRecordReads, logRecordRead } from "./read-log";
import { readCurrentTemplateVersion } from "./templates";

async function recordIn(db: Db) {
  const op = await insertFrameOperation(db, {
    name: "Lauf",
    description: null,
  });
  const id = randomUUID();
  await db.query(
    `INSERT INTO patient.records
       (id, frame_operation_id, number, created_by, kind, template_version_id)
     VALUES ($1, $2, 1, 'anna', 'patientenprotokoll', $3)`,
    [
      id,
      op.id,
      (await readCurrentTemplateVersion(db, "patientenprotokoll")).id,
    ],
  );
  return { op, id };
}

const anna = {
  name: "anna",
  userId: randomUUID(),
  device: "Browser 3f9a1c2e",
};

describe("logRecordRead and listRecordReads", () => {
  it("keep who read which record on which device and when, oldest first", async () => {
    const db = await freshDb();
    const { id } = await recordIn(db);
    const other = await recordIn(db);
    await logRecordRead(db, id, anna);
    await logRecordRead(db, id, {
      name: "UHS 1 · UHS-Gerät 2",
      userId: null,
      device: "UHS-Gerät 2",
    });
    await logRecordRead(db, other.id, anna);

    const reads = await listRecordReads(db, id);
    expect(
      reads.map(({ reader, userId, device }) => ({ reader, userId, device })),
    ).toEqual([
      { reader: "anna", userId: anna.userId, device: "Browser 3f9a1c2e" },
      { reader: "UHS 1 · UHS-Gerät 2", userId: null, device: "UHS-Gerät 2" },
    ]);
    expect(reads[0].readAt.getTime()).toBeLessThanOrEqual(
      reads[1].readAt.getTime(),
    );
  });

  it("merges the same read within a minute of its entry into that entry", async () => {
    const db = await freshDb();
    const { id } = await recordIn(db);
    const at = new Date("2026-12-05T10:00:00Z");
    const later = (seconds: number) => new Date(at.getTime() + seconds * 1000);
    await logRecordRead(db, id, anna, at);
    await logRecordRead(db, id, anna, later(20));
    await logRecordRead(db, id, anna, later(59));
    // Ein anderes Gerät oder ein anderer Leser ist ein eigener Zugriff.
    await logRecordRead(db, id, { ...anna, device: "Browser 99" }, later(30));
    await logRecordRead(db, id, { ...anna, userId: null }, later(31));
    // Eine Minute nach dem Eintrag beginnt ein neuer.
    await logRecordRead(db, id, anna, later(60));
    await logRecordRead(db, id, anna, later(90));

    const reads = await listRecordReads(db, id);
    expect(
      reads.map((r) => [r.readAt.toISOString(), r.device, r.userId]),
    ).toEqual([
      [at.toISOString(), "Browser 3f9a1c2e", anna.userId],
      [later(30).toISOString(), "Browser 99", anna.userId],
      [later(31).toISOString(), "Browser 3f9a1c2e", null],
      [later(60).toISOString(), "Browser 3f9a1c2e", anna.userId],
    ]);
  });

  it("does not merge reads of different records", async () => {
    const db = await freshDb();
    const { id } = await recordIn(db);
    const other = await recordIn(db);
    const at = new Date("2026-12-05T10:00:00Z");
    await logRecordRead(db, id, anna, at);
    await logRecordRead(db, other.id, anna, at);
    expect(await listRecordReads(db, other.id)).toHaveLength(1);
  });

  it("refuses a read without reader or device", async () => {
    const db = await freshDb();
    const { id } = await recordIn(db);
    await expect(logRecordRead(db, id, { ...anna, name: " " })).rejects.toThrow(
      /Wer/,
    );
    await expect(
      logRecordRead(db, id, { ...anna, device: "" }),
    ).rejects.toThrow(/Gerät/);
  });

  it("refuses a read of a record that does not exist", async () => {
    const db = await freshDb();
    await expect(logRecordRead(db, randomUUID(), anna)).rejects.toThrow();
  });

  it("logs reads also after the Rahmeneinsatz is closed (Admin and Führung read on)", async () => {
    const db = await freshDb();
    const { op, id } = await recordIn(db);
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    await logRecordRead(db, id, anna);
    expect(await listRecordReads(db, id)).toHaveLength(1);
  });

  it("cannot be changed, deleted or emptied", async () => {
    const db = await freshDb();
    const { id } = await recordIn(db);
    await logRecordRead(db, id, anna);
    for (const sql of [
      "UPDATE patient.read_log SET reader = 'bert'",
      "DELETE FROM patient.read_log",
      "TRUNCATE patient.read_log",
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow(
        /Lesezugriffs-Protokoll/,
      );
    }
  });
});
