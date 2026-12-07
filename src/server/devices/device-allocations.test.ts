import { describe, expect, it } from "vitest";
import { setUserActive } from "@/server/auth/users";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createStation } from "@/server/strength/stations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { aDisplayDevice, aRoomTablet, aUhsTablet } from "@/test/patient-device";
import {
  allocateDevice,
  allocationOf,
  devicesFor,
  endDeviceAllocation,
} from "./device-allocations";

async function setup() {
  const db = await freshDb();
  const op = await insertFrameOperation(db, {
    name: "Lage",
    description: null,
  });
  const other = await insertFrameOperation(db, {
    name: "Markt",
    description: null,
  });
  const { userId } = await aDisplayDevice(db, null, "ELW-Anzeige");
  return { db, op, other, userId };
}

describe("device allocations", () => {
  it("offers active displays, and shows where one is allocated", async () => {
    const { db, op, other, userId } = await setup();
    await aDisplayDevice(db, null, "Alt-TV").then(({ userId: old }) =>
      setUserActive(db, old, false),
    );
    expect(await devicesFor(db, op.id)).toEqual({
      allocated: [],
      available: [
        {
          userId,
          name: "ELW-Anzeige",
          kind: "anzeige",
          elsewhere: null,
          stationName: null,
        },
      ],
    });

    await allocateDevice(db, other.id, userId, "anna");

    expect((await devicesFor(db, op.id)).available).toEqual([
      {
        userId,
        name: "ELW-Anzeige",
        kind: "anzeige",
        elsewhere: other.number,
        stationName: null,
      },
    ]);
    expect((await devicesFor(db, other.id)).allocated).toMatchObject([
      { userId, elsewhere: null },
    ]);
  });

  it("names the Rahmeneinsatz of an allocation, and nothing once it is closed", async () => {
    const { db, op, userId } = await setup();
    await allocateDevice(db, op.id, userId, "anna");
    expect(await allocationOf(db, userId)).toEqual({
      frameOperationId: op.id,
      frameOperationNumber: op.number,
      frameOperationName: "Lage",
      kind: "anzeige",
      stationId: null,
    });

    await closeFrameOperation(db, op.id);

    expect(await allocationOf(db, userId)).toBeNull();
    expect((await devicesFor(db, op.id)).available).toMatchObject([
      { userId, elsewhere: null },
    ]);
  });

  it("moves a display from a closed Rahmeneinsatz without a note there", async () => {
    const { db, op, other, userId } = await setup();
    await allocateDevice(db, op.id, userId, "anna");
    await closeFrameOperation(db, op.id);

    expect(await allocateDevice(db, other.id, userId, "anna")).toEqual({
      previous: null,
    });
    expect((await allocationOf(db, userId))?.frameOperationId).toBe(other.id);
  });

  it("changes nothing when allocated again to the same Rahmeneinsatz", async () => {
    const { db, op, userId } = await setup();
    await allocateDevice(db, op.id, userId, "anna");
    expect(await allocateDevice(db, op.id, userId, "anna")).toEqual({
      previous: null,
    });
    const { rows } = await db.query("SELECT 1 FROM device_allocations");
    expect(rows).toHaveLength(1);
  });

  it("refuses persons, deactivated displays and a closed Rahmeneinsatz", async () => {
    const { db, op, other, userId } = await setup();
    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO users (id, username, password_hash, role) VALUES (gen_random_uuid(), 'anna', 'x', 'fuehrung') RETURNING id",
    );
    const notFound = new ValidationError("Gerät nicht gefunden.");
    await expect(allocateDevice(db, op.id, rows[0].id, "anna")).rejects.toThrow(
      notFound,
    );
    await setUserActive(db, userId, false);
    await expect(allocateDevice(db, op.id, userId, "anna")).rejects.toThrow(
      notFound,
    );
    await setUserActive(db, userId, true);
    await closeFrameOperation(db, other.id);
    await expect(allocateDevice(db, other.id, userId, "anna")).rejects.toThrow(
      ValidationError,
    );
  });

  it("refuses to end an allocation the Rahmeneinsatz does not have", async () => {
    const { db, op, other, userId } = await setup();
    await allocateDevice(db, other.id, userId, "anna");
    await expect(
      endDeviceAllocation(db, op.id, userId, "anna"),
    ).rejects.toThrow(
      new ValidationError("Das Gerät ist hier nicht zugeteilt."),
    );
  });

  it("allocates a UHS-Tablet to a UHS of the Rahmeneinsatz, and moves it between them", async () => {
    const { db, op, other } = await setup();
    const one = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });
    const two = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 2",
      kind: "uhs",
      author: "anna",
    });
    const foreign = await createStation(db, {
      frameOperationId: other.id,
      name: "UHS Markt",
      kind: "uhs",
      author: "anna",
    });
    const { userId } = await aUhsTablet(db, op.id, null, "UHS-Tablet-1");

    await expect(allocateDevice(db, op.id, userId, "anna")).rejects.toThrow(
      "Ein UHS-Tablet braucht seine UHS.",
    );
    await expect(
      allocateDevice(db, op.id, userId, "anna", foreign.id),
    ).rejects.toThrow("Diese UHS gibt es im Rahmeneinsatz nicht.");

    await allocateDevice(db, op.id, userId, "anna", one.id);
    expect(await allocationOf(db, userId)).toMatchObject({
      kind: "uhs",
      stationId: one.id,
    });
    expect((await devicesFor(db, op.id)).allocated).toMatchObject([
      { name: "UHS-Tablet-1", kind: "uhs", stationName: "UHS 1" },
    ]);

    await allocateDevice(db, op.id, userId, "anna", two.id);
    expect((await allocationOf(db, userId))?.stationId).toBe(two.id);
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toEqual([
      "UHS-Tablet „UHS-Tablet-1“ der UHS „UHS 1“ zugeteilt",
      "UHS-Tablet „UHS-Tablet-1“ der UHS „UHS 2“ zugeteilt",
    ]);
  });

  it("allocates a BR-Tablet to a Bereitstellungsraum, not to a UHS", async () => {
    const { db, op } = await setup();
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const uhs = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 1",
      kind: "uhs",
      author: "anna",
    });
    const { userId } = await aRoomTablet(db, op.id, null, "BR-Tablet-1");

    await expect(allocateDevice(db, op.id, userId, "anna")).rejects.toThrow(
      "Ein BR-Tablet braucht seinen Bereitstellungsraum.",
    );
    await expect(
      allocateDevice(db, op.id, userId, "anna", uhs.id),
    ).rejects.toThrow(
      "Diesen Bereitstellungsraum gibt es im Rahmeneinsatz nicht.",
    );

    await allocateDevice(db, op.id, userId, "anna", room.id);
    expect(await allocationOf(db, userId)).toMatchObject({
      kind: "bereitstellungsraum",
      stationId: room.id,
    });
    expect((await devicesFor(db, op.id)).allocated).toMatchObject([
      {
        name: "BR-Tablet-1",
        kind: "bereitstellungsraum",
        stationName: "BR Nord",
      },
    ]);
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toEqual([
      "BR-Tablet „BR-Tablet-1“ dem Bereitstellungsraum „BR Nord“ zugeteilt",
    ]);
  });
});
