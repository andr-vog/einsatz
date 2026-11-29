import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { freshDb } from "./db";
import { snapshotDb, snapshotDbAndUploads } from "./db-snapshot";

const addFrameOperation = (db: Db, name: string) =>
  db.query(
    "INSERT INTO frame_operations (id, name) VALUES (gen_random_uuid(), $1)",
    [name],
  );

describe("snapshotDb", () => {
  it("is equal when nothing was written", async () => {
    const db = await freshDb();
    await addFrameOperation(db, "Lage");

    expect(await snapshotDb(db)).toEqual(await snapshotDb(db));
  });

  it.each<[string, (db: Db) => Promise<unknown>]>([
    ["a row is added", (db) => addFrameOperation(db, "Hochwasser")],
    [
      "a row is changed",
      (db) => db.query("UPDATE frame_operations SET name = 'B'"),
    ],
    ["a row is deleted", (db) => db.query("DELETE FROM view_links")],
  ])("differs when %s", async (_, write) => {
    const db = await freshDb();
    await addFrameOperation(db, "Lage");
    await db.query(
      `INSERT INTO view_links (id, frame_operation_id, token, label)
       SELECT gen_random_uuid(), id, 'tok', 'Leitstelle' FROM frame_operations`,
    );
    const before = await snapshotDb(db);

    await write(db);

    expect(await snapshotDb(db)).not.toEqual(before);
  });

  it("leaves out the applied migrations", async () => {
    const db = await freshDb();

    expect(Object.keys(await snapshotDb(db))).not.toContain(
      "schema_migrations",
    );
  });
});

describe("snapshotDbAndUploads", () => {
  it("differs when a file is added inside a directory of the uploads", async () => {
    const db = await freshDb();
    const uploadsDir = mkdtempSync(join(tmpdir(), "einsatz-snapshot-"));
    try {
      mkdirSync(join(uploadsDir, "op"));
      const before = await snapshotDbAndUploads(db, uploadsDir);

      writeFileSync(join(uploadsDir, "op", "plan.webp"), "webp");

      expect(await snapshotDbAndUploads(db, uploadsDir)).not.toEqual(before);
    } finally {
      rmSync(uploadsDir, { recursive: true, force: true });
    }
  });
});
