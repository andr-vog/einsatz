import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import { isKnownDevice, newDeviceToken, rememberDevice } from "./known-devices";
import { createChallenge, findChallenge } from "./login-challenges";
import {
  deleteExpiredSessions,
  deleteSession,
  findUserBySessionToken,
  insertSession,
  recordSessionUse,
  revokeLoginsOfUser,
  sessionEnd,
  sessionHasSecondFactor,
} from "./sessions";
import { insertUser } from "./users";

const inAnHour = () => new Date(Date.now() + 60 * 60_000);

async function seedUser(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertUser(db, {
    username: "anna",
    passwordHash: "h",
    role: "fuehrung",
  });
}

describe("deleteExpiredSessions", () => {
  it("removes only the expired sessions, keeping the valid ones", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    const now = new Date();
    await insertSession(db, {
      token: "expired",
      userId: user.id,
      expiresAt: new Date(now.getTime() - 1000),
    });
    await insertSession(db, {
      token: "valid",
      userId: user.id,
      expiresAt: new Date(now.getTime() + 60_000),
    });

    await deleteExpiredSessions(db, now);

    // The valid session still resolves; the expired row is gone.
    expect(await findUserBySessionToken(db, "valid", now)).not.toBeNull();
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM sessions",
    );
    expect(rows[0].count).toBe(1);
  });
});

describe("sessions repository", () => {
  it("resolves a valid token to its user", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    await insertSession(db, {
      token: "tok",
      userId: user.id,
      expiresAt: inAnHour(),
    });

    const found = await findUserBySessionToken(db, "tok");
    // Ohne hinterlegten Namen heißt das Konto als Urheber wie sein Nutzername.
    expect(found).toMatchObject({
      id: user.id,
      username: "anna",
      displayName: "anna",
    });
    // Der breit gereichte Identitätstyp trägt keinen Passwort-Hash.
    expect(found).not.toHaveProperty("passwordHash");
  });

  it("stores nothing from which a valid session can be taken", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    await insertSession(db, {
      token: "tok",
      userId: user.id,
      expiresAt: inAnHour(),
    });
    expect(await findUserBySessionToken(db, "tok")).not.toBeNull();

    const { rows } = await db.query<{ row: Record<string, unknown> }>(
      "SELECT row_to_json(s) AS row FROM sessions s",
    );
    const stored = rows.flatMap(({ row }) => Object.values(row).map(String));
    expect(rows[0].row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    for (const value of stored) {
      expect(await findUserBySessionToken(db, value)).toBeNull();
    }
  });

  it("returns null for an expired token", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    const expiresAt = new Date(Date.now() - 1000);
    await insertSession(db, { token: "old", userId: user.id, expiresAt });

    expect(await findUserBySessionToken(db, "old")).toBeNull();
  });

  it("returns null for an unknown token", async () => {
    const db = await freshDb();
    expect(await findUserBySessionToken(db, "nope")).toBeNull();
  });

  it("deletes a single session by token, leaving the others", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    await insertSession(db, {
      token: "keep",
      userId: user.id,
      expiresAt: inAnHour(),
    });
    await insertSession(db, {
      token: "drop",
      userId: user.id,
      expiresAt: inAnHour(),
    });

    await deleteSession(db, "drop");

    expect(await findUserBySessionToken(db, "drop")).toBeNull();
    expect(await findUserBySessionToken(db, "keep")).not.toBeNull();
  });

  it("revokes every session of one user, leaving another user's intact", async () => {
    const db = await freshDb();
    const anna = await seedUser(db);
    const bob = await insertUser(db, {
      username: "bob",
      passwordHash: "h",
      role: "fuehrung",
    });
    await insertSession(db, {
      token: "anna1",
      userId: anna.id,
      expiresAt: inAnHour(),
    });
    await insertSession(db, {
      token: "anna2",
      userId: anna.id,
      expiresAt: inAnHour(),
    });
    await insertSession(db, {
      token: "bob1",
      userId: bob.id,
      expiresAt: inAnHour(),
    });

    const annasChallenge = await createChallenge(db, anna.id, "zweiter-faktor");
    const bobsChallenge = await createChallenge(db, bob.id, "zweiter-faktor");

    const device = newDeviceToken();
    await rememberDevice(db, device, anna.id);
    await rememberDevice(db, device, bob.id);

    await revokeLoginsOfUser(db, anna.id);

    expect(await isKnownDevice(db, device, anna.id)).toBe(false);
    expect(await isKnownDevice(db, device, bob.id)).toBe(true);

    expect(await findUserBySessionToken(db, "anna1")).toBeNull();
    expect(await findUserBySessionToken(db, "anna2")).toBeNull();
    expect(await findUserBySessionToken(db, "bob1")).not.toBeNull();
    expect(
      await findChallenge(db, annasChallenge, "zweiter-faktor"),
    ).toBeNull();
    expect(
      await findChallenge(db, bobsChallenge, "zweiter-faktor"),
    ).not.toBeNull();
  });
});

describe("revokeLoginsOfUser and setup links", () => {
  it("ends an open setup link of the user, but keeps the used ones", async () => {
    const db = await freshDb();
    const anna = await seedUser(db);
    await db.query(
      `INSERT INTO passkey_setup_links (token_hash, user_id, created_by, expires_at, used_at)
       VALUES ('offen', $1, 'chef', now() + interval '1 hour', NULL),
              ('benutzt', $1, 'chef', now() + interval '1 hour', now())`,
      [anna.id],
    );

    await revokeLoginsOfUser(db, anna.id);

    const { rows } = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM passkey_setup_links",
    );
    expect(rows).toEqual([{ token_hash: "benutzt" }]);
  });

  it("ends open reset links, but keeps them counted", async () => {
    const db = await freshDb();
    const anna = await seedUser(db);
    await db.query(
      `INSERT INTO password_reset_links (token_hash, user_id, expires_at, mailed_to)
       VALUES ('offen', $1, now() + interval '1 hour', 'a@example.org')`,
      [anna.id],
    );

    await revokeLoginsOfUser(db, anna.id);

    const { rows } = await db.query<{ open: boolean }>(
      "SELECT expires_at > now() AS open FROM password_reset_links",
    );
    expect(rows).toEqual([{ open: false }]);
  });
});

describe("session idle timeout", () => {
  const MINUTE = 60_000;
  const IDLE_BOUND = 24 * 60 * MINUTE + 5 * MINUTE;
  const start = new Date("2026-10-01T08:00:00Z");
  const sinceStart = (ms: number) => new Date(start.getTime() + ms);
  const in30Days = sinceStart(30 * 24 * 60 * MINUTE);

  async function sessionStartedAtStart(
    db: Awaited<ReturnType<typeof freshDb>>,
  ) {
    const user = await seedUser(db);
    await insertSession(
      db,
      { token: "tok", userId: user.id, expiresAt: in30Days },
      start,
    );
    return user;
  }

  async function lastSeenAt(db: Awaited<ReturnType<typeof freshDb>>) {
    const { rows } = await db.query<{ last_seen_at: Date }>(
      "SELECT last_seen_at FROM sessions",
    );
    return rows[0].last_seen_at;
  }

  it("resolves the token until 24 h 5 min after the last recorded use", async () => {
    const db = await freshDb();
    await sessionStartedAtStart(db);

    expect(
      await findUserBySessionToken(db, "tok", sinceStart(IDLE_BOUND - 1000)),
    ).not.toBeNull();
    expect(
      await findUserBySessionToken(db, "tok", sinceStart(IDLE_BOUND + 1000)),
    ).toBeNull();
  });

  it("extends the session from a recorded use", async () => {
    const db = await freshDb();
    await sessionStartedAtStart(db);

    await recordSessionUse(db, "tok", sinceStart(10 * MINUTE));

    expect(
      await findUserBySessionToken(
        db,
        "tok",
        sinceStart(10 * MINUTE + IDLE_BOUND - 1000),
      ),
    ).not.toBeNull();
  });

  it("never ends a session before 24 h after a use that was not written down", async () => {
    const db = await freshDb();
    await sessionStartedAtStart(db);
    await recordSessionUse(db, "tok", sinceStart(10 * MINUTE));
    const unwritten = 10 * MINUTE + 5 * MINUTE - 1000;
    await recordSessionUse(db, "tok", sinceStart(unwritten));
    expect(await lastSeenAt(db)).toEqual(sinceStart(10 * MINUTE));

    expect(
      await findUserBySessionToken(
        db,
        "tok",
        sinceStart(unwritten + 24 * 60 * MINUTE - 1000),
      ),
    ).not.toBeNull();
  });

  it("writes a use at most every 5 minutes", async () => {
    const db = await freshDb();
    await sessionStartedAtStart(db);

    await recordSessionUse(db, "tok", sinceStart(2 * MINUTE));
    expect(await lastSeenAt(db)).toEqual(start);
    await recordSessionUse(db, "tok", sinceStart(5 * MINUTE));
    expect(await lastSeenAt(db)).toEqual(sinceStart(5 * MINUTE));
    await recordSessionUse(db, "tok", sinceStart(11 * MINUTE));
    expect(await lastSeenAt(db)).toEqual(sinceStart(11 * MINUTE));
  });

  it("purges idle sessions along with expired ones", async () => {
    const db = await freshDb();
    const user = await sessionStartedAtStart(db);
    await insertSession(
      db,
      { token: "fresh", userId: user.id, expiresAt: in30Days },
      sinceStart(IDLE_BOUND),
    );

    await deleteExpiredSessions(db, sinceStart(IDLE_BOUND + 1000));

    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM sessions",
    );
    expect(rows[0].count).toBe(1);
    expect(
      await findUserBySessionToken(db, "fresh", sinceStart(IDLE_BOUND + 1000)),
    ).not.toBeNull();
  });
});

describe("sessionHasSecondFactor (Spezifikation 20, Voraussetzung 10)", () => {
  it("tells whether a session was signed in with a second factor", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    await insertSession(db, {
      token: "nur-passwort",
      userId: user.id,
      expiresAt: inAnHour(),
    });
    await insertSession(db, {
      token: "mit-faktor",
      userId: user.id,
      expiresAt: inAnHour(),
      secondFactor: true,
    });
    expect(await sessionHasSecondFactor(db, "nur-passwort")).toBe(false);
    expect(await sessionHasSecondFactor(db, "mit-faktor")).toBe(true);
    expect(await sessionHasSecondFactor(db, "unbekannt")).toBe(false);
  });

  it("is false for an expired session", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    await insertSession(db, {
      token: "alt",
      userId: user.id,
      expiresAt: new Date(Date.now() - 1000),
      secondFactor: true,
    });
    expect(await sessionHasSecondFactor(db, "alt")).toBe(false);
  });
});

describe("sessionEnd", () => {
  it("is the earlier of the expiry and the end of the idle time", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    const now = new Date("2026-10-01T08:00:00Z");
    const idle = (24 * 60 + 5) * 60_000;
    await insertSession(
      db,
      {
        token: "kurz",
        userId: user.id,
        expiresAt: new Date(now.getTime() + 60_000),
      },
      now,
    );
    await insertSession(
      db,
      {
        token: "lang",
        userId: user.id,
        expiresAt: new Date(now.getTime() + 2 * idle),
      },
      now,
    );

    expect(await sessionEnd(db, "kurz", now)).toEqual(
      new Date(now.getTime() + 60_000),
    );
    expect(await sessionEnd(db, "lang", now)).toEqual(
      new Date(now.getTime() + idle),
    );
  });

  it("is null for a session that has ended or never was", async () => {
    const db = await freshDb();
    const user = await seedUser(db);
    const now = new Date("2026-10-01T08:00:00Z");
    await insertSession(
      db,
      { token: "alt", userId: user.id, expiresAt: new Date(now.getTime() - 1) },
      now,
    );
    expect(await sessionEnd(db, "alt", now)).toBeNull();
    expect(await sessionEnd(db, "nie", now)).toBeNull();
  });
});
