import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { freshDb } from "@/test/db";
import {
  CHALLENGE_MAX_ATTEMPTS,
  CHALLENGE_TTL_MS,
  claimChallengeAttempt,
  countChallengeFailure,
  createChallenge,
  deleteChallenge,
  findChallenge,
} from "./login-challenges";
import { insertUser } from "./users";

const NOW = new Date("2026-11-28T10:00:00Z");

async function anna(db: Db) {
  return insertUser(db, {
    username: "anna",
    passwordHash: "x",
    role: "fuehrung",
  });
}

describe("login challenges", () => {
  it("hold who is logging in, for what, for 5 minutes", async () => {
    const db = await freshDb();
    const user = await anna(db);
    expect(CHALLENGE_TTL_MS).toBe(5 * 60_000);

    const token = await createChallenge(db, user.id, "zweiter-faktor", NOW);

    expect(await findChallenge(db, token, "zweiter-faktor", NOW)).toMatchObject(
      {
        userId: user.id,
        username: "anna",
        role: "fuehrung",
      },
    );
    expect(await findChallenge(db, token, "einrichtung", NOW)).toBeNull();
    expect(
      await findChallenge(
        db,
        token,
        "zweiter-faktor",
        new Date(NOW.getTime() + CHALLENGE_TTL_MS),
      ),
    ).toBeNull();
    expect(
      await findChallenge(db, "anderes-token", "zweiter-faktor", NOW),
    ).toBeNull();
  });

  it("stores only a hash of the token", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const token = await createChallenge(db, user.id, "zweiter-faktor", NOW);
    const { rows } = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM login_challenges",
    );
    expect(rows[0].token_hash).not.toContain(token);
  });

  it("ends after 5 failed attempts", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const token = await createChallenge(db, user.id, "zweiter-faktor", NOW);
    expect(CHALLENGE_MAX_ATTEMPTS).toBe(5);

    for (let i = 1; i < 5; i++) {
      expect(await countChallengeFailure(db, token)).toEqual({ ended: false });
    }
    expect(await countChallengeFailure(db, token)).toEqual({ ended: true });
    expect(await findChallenge(db, token, "zweiter-faktor", NOW)).toBeNull();
  });

  it("claims an attempt before it is checked, says which is the fifth, and none after", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const token = await createChallenge(db, user.id, "zweiter-faktor", NOW);
    const claim = () =>
      db.transaction((tx) =>
        claimChallengeAttempt(tx, token, "zweiter-faktor", NOW),
      );

    expect(
      await db.transaction((tx) =>
        claimChallengeAttempt(tx, token, "einrichtung", NOW),
      ),
    ).toBeNull();
    for (let i = 1; i < 5; i++) {
      expect(await claim()).toEqual({
        userId: user.id,
        username: "anna",
        role: "fuehrung",
        lastAttempt: false,
      });
    }
    expect(await claim()).toMatchObject({ lastAttempt: true });
    expect(await claim()).toBeNull();
  });

  it("claims nothing for an expired Vor-Anmeldung or a deactivated Nutzer", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const token = await createChallenge(db, user.id, "zweiter-faktor", NOW);
    const later = new Date(NOW.getTime() + CHALLENGE_TTL_MS);
    expect(
      await db.transaction((tx) =>
        claimChallengeAttempt(tx, token, "zweiter-faktor", later),
      ),
    ).toBeNull();
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      user.id,
    ]);
    expect(
      await db.transaction((tx) =>
        claimChallengeAttempt(tx, token, "zweiter-faktor", NOW),
      ),
    ).toBeNull();
  });

  it("is gone once deleted, and a deactivated Nutzer has none", async () => {
    const db = await freshDb();
    const user = await anna(db);
    const token = await createChallenge(db, user.id, "zweiter-faktor", NOW);
    await deleteChallenge(db, token);
    expect(await findChallenge(db, token, "zweiter-faktor", NOW)).toBeNull();

    const other = await createChallenge(db, user.id, "zweiter-faktor", NOW);
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      user.id,
    ]);
    expect(await findChallenge(db, other, "zweiter-faktor", NOW)).toBeNull();
  });

  it("clears expired challenges when a new one is made", async () => {
    const db = await freshDb();
    const user = await anna(db);
    await createChallenge(db, user.id, "zweiter-faktor", NOW);
    await createChallenge(
      db,
      user.id,
      "zweiter-faktor",
      new Date(NOW.getTime() + CHALLENGE_TTL_MS + 1),
    );
    const { rows } = await db.query("SELECT 1 FROM login_challenges");
    expect(rows).toHaveLength(1);
  });
});
