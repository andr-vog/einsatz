import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import {
  countAdmins,
  countUsers,
  findUserById,
  findUserByUsername,
  insertUser,
  listUsers,
  setUserActive,
  updateUserPasswordHash,
  updateUserRole,
} from "./users";

describe("users repository", () => {
  it("inserts a user and finds it by username", async () => {
    const db = await freshDb();
    const created = await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "admin",
    });
    expect(created.id).toBeTruthy();

    const found = await findUserByUsername(db, "anna");
    expect(found).toMatchObject({
      username: "anna",
      passwordHash: "h",
      role: "admin",
    });
  });

  it("returns null for an unknown username", async () => {
    const db = await freshDb();
    expect(await findUserByUsername(db, "nobody")).toBeNull();
  });

  it("rejects a duplicate username", async () => {
    const db = await freshDb();
    await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "fuehrung",
    });
    await expect(
      insertUser(db, { username: "anna", passwordHash: "x", role: "fuehrung" }),
    ).rejects.toThrow();
  });

  it("counts users", async () => {
    const db = await freshDb();
    expect(await countUsers(db)).toBe(0);
    await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "admin",
    });
    expect(await countUsers(db)).toBe(1);
  });

  it("lists users alphabetically and finds by id", async () => {
    const db = await freshDb();
    await insertUser(db, {
      username: "bob",
      passwordHash: "h",
      role: "fuehrung",
    });
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "admin",
    });
    const listed = await listUsers(db);
    expect(listed.map((u) => u.username)).toEqual(["anna", "bob"]);
    // listUsers liefert den hash-freien Identitätstyp.
    expect(listed[0]).not.toHaveProperty("passwordHash");
    expect(await findUserById(db, anna.id)).toMatchObject({ username: "anna" });
    expect(
      await findUserById(db, "00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
  });

  it("lists the e-mail address of each account", async () => {
    const db = await freshDb();
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "fuehrung",
    });
    await insertUser(db, { username: "bob", passwordHash: "h", role: "admin" });
    await db.query(
      "UPDATE users SET email = 'anna@example.org' WHERE id = $1",
      [anna.id],
    );
    expect((await listUsers(db)).map((u) => u.email)).toEqual([
      "anna@example.org",
      null,
    ]);
  });

  it("lists until when an account is locked", async () => {
    const db = await freshDb();
    await insertUser(db, {
      username: "Anna",
      passwordHash: "h",
      role: "admin",
    });
    const until = new Date(Date.now() + 10 * 60_000);
    await db.query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', $1)",
      [until.toISOString()],
    );
    expect((await listUsers(db))[0].lockedUntil).toEqual(until);
  });

  it("updates role and password, and counts admins", async () => {
    const db = await freshDb();
    const u = await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "fuehrung",
    });
    expect(await countAdmins(db)).toBe(0);
    await updateUserRole(db, u.id, "admin");
    expect(await countAdmins(db)).toBe(1);
    await updateUserPasswordHash(db, u.id, "newhash", true);
    expect(await findUserById(db, u.id)).toMatchObject({
      passwordHash: "newhash",
      passwordChangeRequired: true,
    });
  });

  it("deactivates and reactivates a user, and counts only active admins", async () => {
    const db = await freshDb();
    const u = await insertUser(db, {
      username: "anna",
      passwordHash: "h",
      role: "admin",
    });
    expect(await setUserActive(db, u.id, false)).toBe(true);
    expect(await setUserActive(db, u.id, false)).toBe(false);
    expect(await findUserById(db, u.id)).toMatchObject({ active: false });
    expect(await listUsers(db)).toEqual([
      expect.objectContaining({
        username: "anna",
        active: false,
        lockedUntil: null,
        twoFactor: false,
      }),
    ]);
    expect(await countAdmins(db)).toBe(0);

    expect(await setUserActive(db, u.id, true)).toBe(true);
    expect(await findUserById(db, u.id)).toMatchObject({ active: true });
    expect(await countAdmins(db)).toBe(1);
  });
});
