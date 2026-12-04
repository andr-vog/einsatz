import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import {
  forgetDevicesOfUser,
  isKnownDevice,
  KNOWN_DEVICE_TTL_MS,
  MAX_KNOWN_DEVICE_FAILURES,
  newDeviceToken,
  pruneKnownDevices,
  recordDeviceFailure,
  rememberDevice,
} from "./known-devices";
import { hashPassword } from "./password";
import { insertUser } from "./users";

async function seed(db: Db, username: string) {
  return insertUser(db, {
    username,
    passwordHash: await hashPassword("a-good-password"),
    role: "fuehrung",
  });
}

describe("known devices", () => {
  it("knows a device only for the account that signed in on it", async () => {
    const db = await freshDb();
    const anna = await seed(db, "anna");
    const bert = await seed(db, "bert");
    const token = newDeviceToken();
    expect(await isKnownDevice(db, token, anna.id)).toBe(false);

    await rememberDevice(db, token, anna.id);

    expect(await isKnownDevice(db, token, anna.id)).toBe(true);
    expect(await isKnownDevice(db, token, bert.id)).toBe(false);
    expect(await isKnownDevice(db, newDeviceToken(), anna.id)).toBe(false);
    expect(await isKnownDevice(db, undefined, anna.id)).toBe(false);
  });

  it("stores only a hash of the token", async () => {
    const db = await freshDb();
    const anna = await seed(db, "anna");
    const token = newDeviceToken();
    await rememberDevice(db, token, anna.id);
    const { rows } = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM known_devices",
    );
    expect(rows[0].token_hash).not.toContain(token);
  });

  it("ignores a cookie value that cannot be a token", async () => {
    const db = await freshDb();
    const anna = await seed(db, "anna");
    expect(await isKnownDevice(db, "x".repeat(5000), anna.id)).toBe(false);
  });

  it("forgets a device after 10 failures, and a sign-in on it resets the count", async () => {
    const db = await freshDb();
    const anna = await seed(db, "anna");
    const token = newDeviceToken();
    await rememberDevice(db, token, anna.id);
    for (let i = 0; i < MAX_KNOWN_DEVICE_FAILURES - 1; i++) {
      await recordDeviceFailure(db, token, anna.id);
    }
    await rememberDevice(db, token, anna.id);
    for (let i = 0; i < MAX_KNOWN_DEVICE_FAILURES - 1; i++) {
      await recordDeviceFailure(db, token, anna.id);
    }
    expect(await isKnownDevice(db, token, anna.id)).toBe(true);

    await recordDeviceFailure(db, token, anna.id);

    expect(await isKnownDevice(db, token, anna.id)).toBe(false);
  });

  it("forgets a device unused for 90 days", async () => {
    const db = await freshDb();
    const anna = await seed(db, "anna");
    const token = newDeviceToken();
    await rememberDevice(db, token, anna.id);
    const later = new Date(Date.now() + KNOWN_DEVICE_TTL_MS + 1000);
    expect(await isKnownDevice(db, token, anna.id, later)).toBe(false);

    await pruneKnownDevices(db, later);
    const { rows } = await db.query("SELECT 1 FROM known_devices");
    expect(rows).toEqual([]);
  });

  it("forgets all devices of one account", async () => {
    const db = await freshDb();
    const anna = await seed(db, "anna");
    const bert = await seed(db, "bert");
    const token = newDeviceToken();
    await rememberDevice(db, token, anna.id);
    await rememberDevice(db, token, bert.id);

    await forgetDevicesOfUser(db, anna.id);

    expect(await isKnownDevice(db, token, anna.id)).toBe(false);
    expect(await isKnownDevice(db, token, bert.id)).toBe(true);
  });
});
