import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import { LOCK_AFTER_FAILURES, recordFailure } from "./account-lock";
import { adminNotices } from "./admin-notices";
import { type AuthenticatedUser, insertUser, type Role } from "./users";

async function account(
  db: Db,
  username: string,
  role: Role,
): Promise<AuthenticatedUser> {
  return {
    ...(await insertUser(db, { username, passwordHash: "h", role })),
    role,
  };
}

/** Ein Passkey-Eintrag; für diese Hinweise zählt nur, dass es ihn gibt. */
async function withPasskey(db: Db, user: AuthenticatedUser): Promise<void> {
  await db.query(
    `INSERT INTO passkeys (id, user_id, credential_id, public_key, name)
     VALUES ($1, $2, $3, '\\x00', 'iPhone')`,
    [randomUUID(), user.id, randomUUID()],
  );
}

async function lock(db: Db, username: string, now: Date): Promise<void> {
  for (let i = 0; i < LOCK_AFTER_FAILURES; i++) {
    await recordFailure(db, username, now);
  }
}

describe("admin notices", () => {
  it("are only for admins", async () => {
    const db = await freshDb();
    const fuehrung = await account(db, "fritz", "fuehrung");
    await lock(db, "fritz", new Date());

    expect(await adminNotices(db, fuehrung)).toBeNull();
  });

  it("list the accounts whose password login is locked right now", async () => {
    const db = await freshDb();
    const admin = await account(db, "anna", "admin");
    await withPasskey(db, admin);
    await account(db, "bernd", "fuehrung");
    await account(db, "carla", "fuehrung");
    const now = new Date();
    await lock(db, "bernd", now);
    await lock(db, "carla", new Date(now.getTime() - 60 * 60_000));

    expect(await adminNotices(db, admin)).toEqual({
      locked: [
        {
          username: "bernd",
          lockedUntil: new Date(now.getTime() + 15 * 60_000),
        },
      ],
      ownPasskeyMissing: false,
      setupLinksUsed: [],
    });
  });

  it("remind an admin without a passkey to add one", async () => {
    const db = await freshDb();
    const admin = await account(db, "anna", "admin");
    const other = await account(db, "olga", "admin");
    await withPasskey(db, other);

    expect(await adminNotices(db, admin)).toEqual({
      locked: [],
      ownPasskeyMissing: true,
      setupLinksUsed: [],
    });
  });

  it("list the setup links used in the last 24 hours", async () => {
    const db = await freshDb();
    const admin = await account(db, "anna", "admin");
    await withPasskey(db, admin);
    const el = await account(db, "elw-anzeige", "funktion");
    await db.query(
      `INSERT INTO passkey_setup_links (token_hash, user_id, created_by, expires_at, used_at)
       VALUES ('h', $1, 'anna', now() + interval '1 hour', now())`,
      [el.id],
    );

    expect((await adminNotices(db, admin))?.setupLinksUsed).toEqual([
      { username: "elw-anzeige", usedAt: expect.any(Date) },
    ]);
  });
});
