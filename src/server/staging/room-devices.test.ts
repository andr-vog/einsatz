import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import { aRoomTablet, aUhsTablet } from "@/test/patient-device";
import { roomDeviceLabel, roomTabletDevice } from "./room-devices";

async function aRoom(db: Db, name = "BR Nord") {
  const op = await createFrameOperation(db, { name: "Hochwasser" });
  const room = await createStation(db, {
    frameOperationId: op.id,
    name,
    kind: "bereitstellungsraum",
    author: "anna",
  });
  return { op, room };
}

const _logOf = async (db: Db, id: string) =>
  (await listLogEntries(db, id)).map((e) => [e.kind, e.actor, e.text]);

describe("roomTabletDevice", () => {
  it("is the room of the BR-Tablet's allocation, named after the tablet, until it ends", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const { userId } = await aRoomTablet(db, op.id, room.id, "BR-Tablet-1");

    const device = await roomTabletDevice(db, userId);
    expect(device).toMatchObject({
      frameOperationId: op.id,
      stationId: room.id,
      roomName: "BR Nord",
    });
    expect(roomDeviceLabel(device as NonNullable<typeof device>)).toBe(
      "BR Nord · BR-Tablet-1",
    );

    await closeFrameOperation(db, op.id, "anna");
    expect(await roomTabletDevice(db, userId)).toBeNull();
  });

  it("knows no room for a BR-Tablet without allocation or a UHS-Tablet", async () => {
    const db = await freshDb();
    const { op } = await aRoom(db);
    const uhs = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });

    const idle = await aRoomTablet(db, op.id, null);
    const uhsTablet = await aUhsTablet(db, op.id, uhs.id);
    expect(await roomTabletDevice(db, idle.userId)).toBeNull();
    expect(await roomTabletDevice(db, uhsTablet.userId)).toBeNull();
  });
});
