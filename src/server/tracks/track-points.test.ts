import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import {
  listTracks,
  recordTrackPoints,
  type SymbolPosition,
} from "./track-points";

async function aFrameOperation(db: Db, exercise = false) {
  return insertFrameOperation(db, {
    name: "Lage",
    description: null,
    exercise,
  });
}

const symbolA = randomUUID();
const symbolB = randomUUID();

function at(
  frameOperationId: string,
  mapSymbolId: string,
  lat: number,
  time: string,
  label = "RK 83/1",
): SymbolPosition {
  return {
    frameOperationId,
    mapSymbolId,
    traccarDeviceId: 7,
    label,
    lat,
    lng: 9.2,
    at: new Date(`2026-12-06T${time}Z`),
  };
}

describe("recordTrackPoints", () => {
  it("records a point only after 25 m or 5 minutes", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    await recordTrackPoints(db, [at(op.id, symbolA, 48.9, "10:00:00")]);
    await recordTrackPoints(db, [at(op.id, symbolA, 48.9001, "10:00:10")]);
    await recordTrackPoints(db, [at(op.id, symbolA, 48.9005, "10:00:20")]);
    await recordTrackPoints(db, [at(op.id, symbolA, 48.9005, "10:05:20")]);

    const [track] = await listTracks(db, op.id);
    expect(track.points.map((p) => p.at.toISOString().slice(11, 19))).toEqual([
      "10:00:00",
      "10:00:20",
      "10:05:20",
    ]);
  });

  it("keeps one Spur per Kartenzeichen, named by its latest label", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    await recordTrackPoints(db, [
      at(op.id, symbolA, 48.9, "10:00:00", "RK 83/2"),
      at(op.id, symbolB, 48.8, "10:00:00", "Alt"),
    ]);
    await recordTrackPoints(db, [
      at(op.id, symbolB, 48.81, "10:01:00", "Florian 1"),
    ]);

    expect(
      (await listTracks(db, op.id)).map((t) => [t.label, t.points.length]),
    ).toEqual([
      ["Florian 1", 2],
      ["RK 83/2", 1],
    ]);
  });

  it("lists nothing of other Rahmeneinsätze", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    await recordTrackPoints(db, [at(other.id, symbolA, 48.9, "10:00:00")]);
    expect(await listTracks(db, op.id)).toEqual([]);
  });

  it("keeps the points unchanged and undeletable", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await recordTrackPoints(db, [at(op.id, symbolA, 48.9, "10:00:00")]);

    for (const sql of [
      "UPDATE track_points SET lat = 1",
      "DELETE FROM track_points",
      "TRUNCATE track_points",
    ]) {
      await expect(db.query(sql), sql).rejects.toThrow(
        /Fahrzeugspuren lassen sich nicht ändern oder löschen/,
      );
    }
  });

  it("goes with a deleted exercise", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db, true);
    await recordTrackPoints(db, [at(op.id, symbolA, 48.9, "10:00:00")]);

    await db.query("SELECT delete_exercise($1)", [op.id]);

    const { rows } = await db.query("SELECT 1 FROM track_points");
    expect(rows).toEqual([]);
  });
});
