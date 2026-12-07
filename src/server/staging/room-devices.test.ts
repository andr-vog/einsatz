import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import { aRoomTablet, aUhsTablet } from "@/test/patient-device";
import { ValidationError } from "../validation";
import {
  createRoomCode,
  findRoomDevice,
  INVALID_ROOM_CODE,
  listRoomDevices,
  ROOM_CODE_TTL_MS,
  ROOM_DEVICE_IDLE_LIMIT_MS,
  redeemRoomCode,
  roomDeviceLabel,
  roomOfCode,
  roomTabletDevice,
  signOutRoomDevices,
} from "./room-devices";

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

const logOf = async (db: Db, id: string) =>
  (await listLogEntries(db, id)).map((e) => [e.kind, e.actor, e.text]);

describe("createRoomCode", () => {
  it("creates a long one-time code valid for 30 minutes and notes it", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const now = new Date("2026-12-03T09:00:00Z");

    const created = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
      now,
    });

    expect(created.frameOperationId).toBe(op.id);
    expect(created.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.expiresAt).toEqual(
      new Date(now.getTime() + ROOM_CODE_TTL_MS),
    );
    expect(ROOM_CODE_TTL_MS).toBe(30 * 60_000);
    expect(await logOf(db, op.id)).toContainEqual([
      "raumcode-erzeugt",
      "chef",
      "QR-Code für ein Raumgerät von „BR Nord“ erzeugt",
    ]);
    const { rows } = await db.query("SELECT code_hash FROM room_devices");
    expect(rows[0].code_hash).not.toContain(created.code);
  });

  it("refuses a Stelle that is not a Bereitstellungsraum", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const uhs = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });

    await expect(
      createRoomCode(db, { stationId: uhs.id, actor: "chef" }),
    ).rejects.toThrow(
      new ValidationError("Raumgeräte gibt es nur für Bereitstellungsräume."),
    );
  });

  it("refuses a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    await closeFrameOperation(db, op.id, "chef");

    await expect(
      createRoomCode(db, { stationId: room.id, actor: "chef" }),
    ).rejects.toThrow(ValidationError);
  });
});

describe("redeemRoomCode", () => {
  it("signs in exactly one device per code, numbered per room", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const first = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });

    const device = await redeemRoomCode(db, { code: first.code });

    expect(device.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await findRoomDevice(db, device.token)).toMatchObject({
      frameOperationId: op.id,
      stationId: room.id,
      roomName: "BR Nord",
      number: 1,
    });
    await expect(redeemRoomCode(db, { code: first.code })).rejects.toThrow(
      new ValidationError(INVALID_ROOM_CODE),
    );

    const second = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    const other = await redeemRoomCode(db, { code: second.code });
    expect((await findRoomDevice(db, other.token))?.number).toBe(2);
    expect(await findRoomDevice(db, device.token)).not.toBeNull();
    expect(await logOf(db, op.id)).toContainEqual([
      "raumgerät-angemeldet",
      "BR Nord · Raumgerät 2",
      "Raumgerät 2 von „BR Nord“ angemeldet",
    ]);
  });

  it("refuses an expired code", async () => {
    const db = await freshDb();
    const { room } = await aRoom(db);
    const now = new Date("2026-12-03T09:00:00Z");
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
      now,
    });

    await expect(
      redeemRoomCode(db, {
        code,
        now: new Date(now.getTime() + ROOM_CODE_TTL_MS + 1),
      }),
    ).rejects.toThrow(new ValidationError(INVALID_ROOM_CODE));
  });

  it("refuses a code replaced by a newer one", async () => {
    const db = await freshDb();
    const { room } = await aRoom(db);
    const old = await createRoomCode(db, { stationId: room.id, actor: "chef" });
    await createRoomCode(db, { stationId: room.id, actor: "chef" });

    await expect(redeemRoomCode(db, { code: old.code })).rejects.toThrow(
      new ValidationError(INVALID_ROOM_CODE),
    );
  });

  it("refuses an unknown code and a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });

    await expect(redeemRoomCode(db, { code: "x".repeat(43) })).rejects.toThrow(
      new ValidationError(INVALID_ROOM_CODE),
    );
    await closeFrameOperation(db, op.id, "chef");
    await expect(redeemRoomCode(db, { code })).rejects.toThrow(
      new ValidationError(INVALID_ROOM_CODE),
    );
  });
});

describe("roomOfCode", () => {
  it("names the room of a valid code without redeeming it", async () => {
    const db = await freshDb();
    const { room } = await aRoom(db);
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });

    expect(await roomOfCode(db, code)).toBe("BR Nord");
    expect(await roomOfCode(db, code)).toBe("BR Nord");
    await redeemRoomCode(db, { code });
    expect(await roomOfCode(db, code)).toBeNull();
    expect(await roomOfCode(db, "nichts")).toBeNull();
  });
});

describe("findRoomDevice", () => {
  it("knows no device after closing the Rahmeneinsatz or for a foreign token", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    const { token } = await redeemRoomCode(db, { code });

    expect(await findRoomDevice(db, "nichts")).toBeNull();
    await closeFrameOperation(db, op.id, "chef");
    expect(await findRoomDevice(db, token)).toBeNull();
  });

  it("knows no device that has been idle for the idle limit, and lists it no more", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    const signedInAt = new Date("2026-12-03T09:00:00Z");
    const { token } = await redeemRoomCode(db, { code, now: signedInAt });
    const lastUse = new Date(
      signedInAt.getTime() + ROOM_DEVICE_IDLE_LIMIT_MS - 1,
    );
    const idleTooLong = new Date(lastUse.getTime() + ROOM_DEVICE_IDLE_LIMIT_MS);

    expect(await findRoomDevice(db, token, lastUse)).not.toBeNull();
    expect(await findRoomDevice(db, token, idleTooLong)).toBeNull();
    expect(await listRoomDevices(db, op.id, idleTooLong)).toEqual([]);
  });

  it("notes when the device was last used", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    const { token } = await redeemRoomCode(db, { code });
    const later = new Date(Date.now() + 10 * 60_000);

    await findRoomDevice(db, token, later);

    expect((await listRoomDevices(db, op.id))[0].lastUsedAt).toEqual(later);
  });
});

describe("signOutRoomDevices", () => {
  it("signs out every device of the room and voids its open code", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const süd = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Süd",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const signIn = async (stationId: string) =>
      (
        await redeemRoomCode(db, {
          code: (await createRoomCode(db, { stationId, actor: "chef" })).code,
        })
      ).token;
    const a = await signIn(room.id);
    const b = await signIn(room.id);
    const elsewhere = await signIn(süd.id);
    const open = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });

    expect(
      await signOutRoomDevices(db, { stationId: room.id, actor: "chef" }),
    ).toBe(op.id);

    expect(await findRoomDevice(db, a)).toBeNull();
    expect(await findRoomDevice(db, b)).toBeNull();
    expect(await findRoomDevice(db, elsewhere)).not.toBeNull();
    await expect(redeemRoomCode(db, { code: open.code })).rejects.toThrow(
      new ValidationError(INVALID_ROOM_CODE),
    );
    expect(await logOf(db, op.id)).toContainEqual([
      "raumgeräte-abgemeldet",
      "chef",
      "Raumgeräte von „BR Nord“ abgemeldet (2)",
    ]);
  });
});

describe("listRoomDevices", () => {
  it("lists the signed-in devices per room, not open codes or signed-out ones", async () => {
    const db = await freshDb();
    const { op, room } = await aRoom(db);
    const now = new Date("2026-12-03T09:12:00Z");
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    await redeemRoomCode(db, { code, now });
    await createRoomCode(db, { stationId: room.id, actor: "chef" });

    expect(await listRoomDevices(db, op.id, now)).toEqual([
      {
        stationId: room.id,
        number: 1,
        signedInAt: now,
        lastUsedAt: now,
      },
    ]);
  });
});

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
