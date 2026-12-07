import { describe, expect, it } from "vitest";
import { setUserActive } from "@/server/auth/users";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { aDisplayDevice } from "@/test/patient-device";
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
        { userId, name: "ELW-Anzeige", kind: "anzeige", elsewhere: null },
      ],
    });

    await allocateDevice(db, other.id, userId, "anna");

    expect((await devicesFor(db, op.id)).available).toEqual([
      { userId, name: "ELW-Anzeige", kind: "anzeige", elsewhere: other.number },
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
});
