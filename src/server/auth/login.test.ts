import { generateSync } from "otplib";
import { describe, expect, it, vi } from "vitest";
import type { Db, Queryable } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { enableTotp } from "@/test/totp";
import {
  isKnownDevice,
  MAX_KNOWN_DEVICE_FAILURES,
  newDeviceToken,
  rememberDevice,
} from "./known-devices";
import {
  attemptLogin,
  authenticate,
  completeLogin,
  createSession,
  verifySecondFactor,
} from "./login";
import { createChallenge } from "./login-challenges";
import { hashPassword } from "./password";
import { LoginRateLimiter } from "./rate-limit";
import {
  findUserBySessionToken,
  insertSession,
  recordSessionUse,
  sessionHasSecondFactor,
} from "./sessions";
import { insertUser, setUserActive } from "./users";

async function seedAnna(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertUser(db, {
    username: "anna",
    passwordHash: await hashPassword("a-good-password"),
    role: "fuehrung",
  });
}

describe("authenticate", () => {
  it("returns the user for correct credentials", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    expect(await authenticate(db, "anna", "a-good-password")).toMatchObject({
      id: user.id,
    });
  });

  it("finds the user whatever the case of the typed username", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    expect(await authenticate(db, "ANNA", "a-good-password")).toMatchObject({
      id: user.id,
    });
  });

  it("returns null for a wrong password", async () => {
    const db = await freshDb();
    await seedAnna(db);
    expect(await authenticate(db, "anna", "wrong-password!")).toBeNull();
  });

  it("returns null for an unknown user", async () => {
    const db = await freshDb();
    expect(await authenticate(db, "ghost", "whatever-1234")).toBeNull();
  });
});

describe("attemptLogin", () => {
  const IP = "10.0.0.1";

  it("returns ok with the user for correct credentials", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    const result = await attemptLogin(
      db,
      new LoginRateLimiter(),
      IP,
      "anna",
      "a-good-password",
    );
    expect(result).toEqual({ status: "ok", user });
  });

  it("counts a wrong password and refuses even the correct one once the pair budget is used up", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = new LoginRateLimiter(2, 1000, 60_000);
    expect(
      await attemptLogin(db, limiter, IP, "anna", "wrong-1!!!!!!"),
    ).toEqual({ status: "invalid" });
    await attemptLogin(db, limiter, IP, "anna", "wrong-2!!!!!!");
    const result = await attemptLogin(
      db,
      limiter,
      IP,
      "anna",
      "a-good-password",
    );
    expect(result).toEqual({ status: "rate-limited" });
  });

  it("resets the pair failure count on a successful login", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = new LoginRateLimiter(2, 1000, 60_000);
    await attemptLogin(db, limiter, IP, "anna", "wrong!!!!!!!");
    await attemptLogin(db, limiter, IP, "anna", "a-good-password");
    await attemptLogin(db, limiter, IP, "anna", "wrong!!!!!!!");
    const result = await attemptLogin(
      db,
      limiter,
      IP,
      "anna",
      "a-good-password",
    );
    expect(result.status).toBe("ok");
  });

  it("does not count a successful login against the IP budget", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = new LoginRateLimiter(5, 1, 60_000);
    await attemptLogin(db, limiter, IP, "anna", "a-good-password");
    const result = await attemptLogin(
      db,
      limiter,
      IP,
      "anna",
      "a-good-password",
    );
    expect(result.status).toBe("ok");
  });

  it("does not count an attempt whose check fails, and passes the error on", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = new LoginRateLimiter(1, 1, 60_000);
    const fail = () => Promise.reject(new Error("database down"));
    const down: Db = {
      query: fail,
      exec: fail,
      transaction: fail,
      close: () => Promise.resolve(),
    };
    await expect(
      attemptLogin(down, limiter, IP, "anna", "a-good-password"),
    ).rejects.toThrow("database down");
    const result = await attemptLogin(
      db,
      limiter,
      IP,
      "anna",
      "a-good-password",
    );
    expect(result.status).toBe("ok");
  });
});

describe("attemptLogin in the Systemprotokoll", () => {
  const IP = "192.168.17.42";

  const logged = async (db: Queryable) =>
    (await listSystemLogEntries(db)).map(({ kind, actor, text, ip }) => ({
      kind,
      actor,
      text,
      ip,
    }));

  it("records nothing yet for a right password; the login is not complete", async () => {
    const db = await freshDb();
    await seedAnna(db);
    expect(
      await attemptLogin(
        db,
        new LoginRateLimiter(),
        IP,
        "ANNA",
        "a-good-password",
      ),
    ).toMatchObject({ status: "ok" });
    expect(await logged(db)).toEqual([]);
  });

  it("records a completed login with its method and the shortened IP address, and opens a session", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);

    const { token } = await completeLogin(db, anna, IP, "Passwort und TOTP");

    expect(await logged(db)).toEqual([
      {
        kind: "anmeldung-erfolgreich",
        actor: "anna",
        text: "Anmeldung von „anna“ mit Passwort und TOTP",
        ip: "192.168.17.0",
      },
    ]);
    expect(await findUserBySessionToken(db, token)).toMatchObject({
      id: anna.id,
    });
  });

  it("names an existing account after a wrong password", async () => {
    const db = await freshDb();
    await seedAnna(db);
    await attemptLogin(db, new LoginRateLimiter(), IP, "anna", "falsch-falsch");
    expect(await logged(db)).toEqual([
      {
        kind: "anmeldung-fehlgeschlagen",
        actor: "anna",
        text: "Anmeldung von „anna“ fehlgeschlagen",
        ip: "192.168.17.0",
      },
    ]);
  });

  it("tells a deactivated account apart when the password was right, but refuses it all the same", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    await setUserActive(db, anna.id, false);

    expect(
      await attemptLogin(
        db,
        new LoginRateLimiter(),
        IP,
        "anna",
        "a-good-password",
      ),
    ).toEqual({ status: "invalid" });
    await attemptLogin(db, new LoginRateLimiter(), IP, "anna", "falsch-falsch");

    expect((await logged(db)).map((e) => e.text).toReversed()).toEqual([
      "Anmeldung von „anna“ fehlgeschlagen (Konto deaktiviert)",
      "Anmeldung von „anna“ fehlgeschlagen",
    ]);
  });

  it.each([
    ["Einsatzleiter mobil", "role = 'einsatzleiter_mobil'"],
    ["a Funktionskonto", "role = 'funktion', device_kind = 'anzeige'"],
  ])(
    "refuses %s a password login even with the right password",
    async (_, set) => {
      const db = await freshDb();
      const anna = await seedAnna(db);
      await db.query(`UPDATE users SET ${set} WHERE id = $1`, [anna.id]);

      expect(
        await attemptLogin(
          db,
          new LoginRateLimiter(),
          IP,
          "anna",
          "a-good-password",
        ),
      ).toEqual({ status: "invalid" });
      expect((await logged(db))[0].text).toBe(
        "Anmeldung von „anna“ fehlgeschlagen (nur per Passkey)",
      );
    },
  );

  it("keeps an unknown Nutzername out of the log", async () => {
    const db = await freshDb();
    await attemptLogin(db, new LoginRateLimiter(), IP, "mallory", "egal-egal");
    expect(await logged(db)).toEqual([
      {
        kind: "anmeldung-fehlgeschlagen",
        actor: null,
        text: "Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen",
        ip: "192.168.17.0",
      },
    ]);
  });

  it("records nothing for an attempt the rate limit refuses unchecked", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = new LoginRateLimiter(1, 1000, 60_000);
    await attemptLogin(db, limiter, IP, "anna", "falsch-falsch");
    await attemptLogin(db, limiter, IP, "anna", "a-good-password");
    expect(await logged(db)).toHaveLength(1);
  });
});

describe("attemptLogin with the Kontosperre", () => {
  const IP = "192.168.17.42";
  /** Großzügig, damit nur die Kontosperre greift. */
  const generous = () => new LoginRateLimiter(1000, 1000, 60_000);

  async function failTimes(db: Db, limiter: LoginRateLimiter, n: number) {
    for (let i = 0; i < n; i++) {
      await attemptLogin(db, limiter, IP, "anna", "falsch-falsch");
    }
  }

  it("refuses even the right password for 15 minutes after 10 failures, and says so once", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = generous();
    await failTimes(db, limiter, 10);

    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toEqual({ status: "rate-limited" });
    await failTimes(db, limiter, 3);

    const entries = await listSystemLogEntries(db);
    expect(entries.filter((e) => e.kind === "anmeldung-gesperrt")).toEqual([
      expect.objectContaining({
        actor: "anna",
        text: "Passwort-Anmeldung von „anna“ nach 10 Fehlversuchen für 15 Minuten gesperrt",
        ip: "192.168.17.0",
      }),
    ]);
    expect(
      entries.filter((e) => e.kind === "anmeldung-fehlgeschlagen"),
    ).toHaveLength(10);
  });

  it("counts attempts during a lock against the IP limit, so one address cannot keep an account locked", async () => {
    const db = await freshDb();
    await seedAnna(db);
    await db.query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', now() + interval '10 minutes')",
    );
    const limiter = new LoginRateLimiter(3, 1000, 60_000);
    await failTimes(db, limiter, 3);

    // Die Sperre ist vorbei, das IP-Limit dieser Adresse aber aufgebraucht.
    await db.query("DELETE FROM login_locks");
    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toEqual({ status: "rate-limited" });
    expect(
      await attemptLogin(
        db,
        limiter,
        "192.168.99.1",
        "anna",
        "a-good-password",
      ),
    ).toMatchObject({ status: "ok" });
  });

  it("checks at most 10 of many simultaneous wrong passwords and locks the account once", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = generous();

    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        attemptLogin(db, limiter, IP, "anna", "falsch-falsch"),
      ),
    );

    expect(results.filter((r) => r.status === "invalid")).toHaveLength(10);
    expect(results.filter((r) => r.status === "rate-limited")).toHaveLength(20);
    const entries = await listSystemLogEntries(db);
    expect(
      entries.filter((e) => e.kind === "anmeldung-fehlgeschlagen"),
    ).toHaveLength(10);
    expect(entries.filter((e) => e.kind === "anmeldung-gesperrt")).toHaveLength(
      1,
    );
    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toEqual({ status: "rate-limited" });
  });

  it("does not count a right password among simultaneous attempts", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = generous();

    const results = await Promise.all([
      ...Array.from({ length: 9 }, () =>
        attemptLogin(db, limiter, IP, "anna", "falsch-falsch"),
      ),
      attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ]);

    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM login_failures WHERE username_lower = 'anna'",
    );
    expect(rows[0].count).toBe(9);
  });

  it("locks an unknown Nutzername as well, without recording the lock", async () => {
    const db = await freshDb();
    const limiter = generous();
    for (let i = 0; i < 10; i++) {
      await attemptLogin(db, limiter, IP, "niemand", "falsch-falsch");
    }
    expect(
      await attemptLogin(db, limiter, IP, "niemand", "falsch-falsch"),
    ).toEqual({ status: "rate-limited" });
    expect(
      (await listSystemLogEntries(db)).filter(
        (e) => e.kind === "anmeldung-gesperrt",
      ),
    ).toEqual([]);
  });

  it("keeps counting failures after a right password alone, but forgets them after a completed login", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const limiter = generous();
    await failTimes(db, limiter, 9);
    await attemptLogin(db, limiter, IP, "anna", "a-good-password");
    await failTimes(db, limiter, 1);
    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toEqual({ status: "rate-limited" });

    await db.query("DELETE FROM login_locks");
    await failTimes(db, limiter, 9);
    await completeLogin(db, anna, IP, "Passwort");
    await failTimes(db, limiter, 9);

    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toMatchObject({ status: "ok" });
  });

  it("lets a known device in during a lock, without counting its failures for the lock", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const limiter = generous();
    const device = newDeviceToken();
    await rememberDevice(db, device, anna.id);
    await failTimes(db, limiter, 10);

    expect(
      await attemptLogin(db, limiter, IP, "anna", "falsch-falsch", device),
    ).toEqual({ status: "invalid" });
    expect(
      await attemptLogin(db, limiter, IP, "Anna", "a-good-password", device),
    ).toMatchObject({ status: "ok", user: { id: anna.id } });
    // Ein anderes Gerät bleibt gesperrt.
    expect(
      await attemptLogin(
        db,
        limiter,
        IP,
        "anna",
        "a-good-password",
        newDeviceToken(),
      ),
    ).toEqual({ status: "rate-limited" });
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM login_failures",
    );
    expect(rows[0].count).toBe(0);
  });

  it("forgets a known device after 10 failures on it, which then meets the lock", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const limiter = generous();
    const device = newDeviceToken();
    await rememberDevice(db, device, anna.id);
    await failTimes(db, limiter, 10);
    for (let i = 0; i < MAX_KNOWN_DEVICE_FAILURES; i++) {
      await attemptLogin(db, limiter, IP, "anna", "falsch-falsch", device);
    }

    expect(await isKnownDevice(db, device, anna.id)).toBe(false);
    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password", device),
    ).toEqual({ status: "rate-limited" });
  });

  it("treats a device known for another account like any other", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const bert = await insertUser(db, {
      username: "bert",
      passwordHash: await hashPassword("a-good-password"),
      role: "fuehrung",
    });
    const limiter = generous();
    const device = newDeviceToken();
    await rememberDevice(db, device, bert.id);
    await failTimes(db, limiter, 10);

    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password", device),
    ).toEqual({ status: "rate-limited" });
  });

  it("leaves the lock of the password login standing after a login with a passkey", async () => {
    const db = await freshDb();
    const anna = await seedAnna(db);
    const limiter = generous();
    await failTimes(db, limiter, 10);

    await completeLogin(db, anna, IP, "Passkey");

    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toEqual({ status: "rate-limited" });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "anmeldung-erfolgreich",
      text: "Anmeldung von „anna“ mit Passkey",
    });
  });
});

describe("completeLogin and the second factor of the session", () => {
  it.each([
    ["Passwort", false],
    ["Passwort und TOTP", true],
    ["Wiederherstellungscode", true],
    ["Passkey", true],
    ["Passkey über Einrichtungslink", true],
    ["Passwort über Einladung", false],
    ["Passwort über Registrierungs-QR", false],
  ] as const)(
    "marks a login with %s: second factor %s",
    async (method, expected) => {
      const db = await freshDb();
      const anna = await seedAnna(db);
      const { token } = await completeLogin(db, anna, "203.0.113.7", method);
      expect(await sessionHasSecondFactor(db, token)).toBe(expected);
    },
  );
});

describe("createSession", () => {
  it("creates a session that resolves to the user, valid for ~30 days", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    const now = 1_000_000;
    const thirtyDays = 30 * 24 * 60 * 60_000;
    const { token, expiresAt } = await createSession(db, user.id, now);

    expect(expiresAt.getTime()).toBe(now + thirtyDays);
    await recordSessionUse(db, token, new Date(now + thirtyDays - 60_000));
    const before = await findUserBySessionToken(
      db,
      token,
      new Date(now + thirtyDays - 1),
    );
    expect(before).toMatchObject({ id: user.id });
    const after = await findUserBySessionToken(
      db,
      token,
      new Date(now + thirtyDays),
    );
    expect(after).toBeNull();
  });

  it("ends a session of Einsatzleiter mobil after 12 hours, used or not", async () => {
    const db = await freshDb();
    const user = await insertUser(db, {
      username: "el-mobil",
      passwordHash: await hashPassword("a-good-password"),
      role: "einsatzleiter_mobil",
    });
    const now = 1_000_000;
    const twelveHours = 12 * 60 * 60_000;
    const { token, expiresAt } = await createSession(db, user.id, now);

    expect(expiresAt.getTime()).toBe(now + twelveHours);
    await recordSessionUse(db, token, new Date(now + twelveHours - 60_000));
    expect(
      await findUserBySessionToken(db, token, new Date(now + twelveHours - 1)),
    ).toMatchObject({ id: user.id });
    expect(
      await findUserBySessionToken(db, token, new Date(now + twelveHours)),
    ).toBeNull();
  });

  it("counts the login as the session's last use", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    const now = 1_000_000;
    const { token } = await createSession(db, user.id, now);

    const idleBound = (24 * 60 + 5) * 60_000;
    expect(
      await findUserBySessionToken(db, token, new Date(now + idleBound - 1000)),
    ).toMatchObject({ id: user.id });
    expect(
      await findUserBySessionToken(db, token, new Date(now + idleBound + 1000)),
    ).toBeNull();
  });

  it("creates distinct tokens each time", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    const a = await createSession(db, user.id);
    const b = await createSession(db, user.id);
    expect(a.token).not.toBe(b.token);
  });

  it("purges expired sessions when a new one is created (purge-on-write)", async () => {
    const db = await freshDb();
    const user = await seedAnna(db);
    await insertSession(db, {
      token: "stale",
      userId: user.id,
      expiresAt: new Date(Date.now() - 1000),
    });

    const fresh = await createSession(db, user.id);

    const { rows } = await db.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM sessions",
    );
    expect(rows[0].count).toBe("1");
    expect(await findUserBySessionToken(db, fresh.token)).not.toBeNull();
  });

  it("still logs in when the best-effort purge fails", async () => {
    // A db whose INSERT succeeds but whose purge DELETE rejects.
    const purgeBoom = new Error("purge boom");
    const inserted: string[] = [];
    const db = {
      query: async (text: string, params?: readonly unknown[]) => {
        if (text.startsWith("DELETE")) throw purgeBoom;
        if (text.startsWith("INSERT")) inserted.push(String(params?.[0] ?? ""));
        return { rows: [] };
      },
    } as unknown as Parameters<typeof createSession>[0];

    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const { token } = await createSession(db, "user-1");
    expect(token).toBeTruthy();
    expect(inserted).toHaveLength(1); // the session was written despite the purge failure
    expect(errorLog).toHaveBeenCalledWith(
      "Aufräumen abgelaufener Sessions fehlgeschlagen:",
      purgeBoom,
    );
    errorLog.mockRestore();
  });
});

describe("verifySecondFactor", () => {
  const IP = "192.168.17.42";
  const NOW = new Date();

  async function annaWithTotp(db: Queryable & Db) {
    const anna = await seedAnna(db);
    const { secret, recoveryCodes: codes } = await enableTotp(
      db,
      anna.id,
      new Date(NOW.getTime() - 60_000),
    );
    const challenge = await createChallenge(db, anna.id, "zweiter-faktor");
    return { anna, secret, codes, challenge };
  }
  const limiter = () => new LoginRateLimiter();
  const currentCode = (secret: string) =>
    generateSync({ secret, epoch: Math.floor(Date.now() / 1000) });
  const kinds = async (db: Queryable) =>
    (await listSystemLogEntries(db)).map((e) => e.kind).toReversed();

  it("accepts the current TOTP code once and ends the Vor-Anmeldung", async () => {
    const db = await freshDb();
    const { anna, secret, challenge } = await annaWithTotp(db);

    expect(
      await verifySecondFactor(
        db,
        limiter(),
        challenge,
        currentCode(secret),
        IP,
      ),
    ).toEqual({
      status: "ok",
      user: { userId: anna.id, username: "anna", role: "fuehrung" },
      method: "Passwort und TOTP",
    });
    expect(
      await verifySecondFactor(
        db,
        limiter(),
        challenge,
        currentCode(secret),
        IP,
      ),
    ).toEqual({ status: "expired" });
  });

  it("accepts a recovery code and records that it was used, with how many are left", async () => {
    const db = await freshDb();
    const { codes, challenge } = await annaWithTotp(db);

    expect(
      await verifySecondFactor(db, limiter(), challenge, codes[0], IP),
    ).toMatchObject({
      status: "ok",
      method: "Wiederherstellungscode",
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "wiederherstellungscode-genutzt",
      actor: "anna",
      text: "Wiederherstellungscode von „anna“ genutzt, noch 9 übrig",
      // Bleibt dauerhaft; die IP steht nur im Anmeldeeintrag, der nach
      // 90 Tagen gelöscht wird.
      ip: null,
    });
  });

  it("refuses a wrong code, records it, counts it for the Kontosperre and ends after 5", async () => {
    const db = await freshDb();
    const { challenge } = await annaWithTotp(db);

    for (let i = 0; i < 4; i++) {
      expect(
        await verifySecondFactor(db, limiter(), challenge, "000000", IP),
      ).toEqual({
        status: "invalid",
      });
    }
    expect(
      await verifySecondFactor(db, limiter(), challenge, "000000", IP),
    ).toEqual({
      status: "expired",
    });

    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "anmeldung-fehlgeschlagen",
      actor: "anna",
      text: "Anmeldung von „anna“ fehlgeschlagen (zweiter Faktor)",
      ip: "192.168.17.0",
    });
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM login_failures WHERE username_lower = 'anna'",
    );
    expect(rows[0].count).toBe(5);
  });

  it("counts every one of many simultaneous attempts before checking it", async () => {
    const db = await freshDb();
    const { challenge } = await annaWithTotp(db);

    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        verifySecondFactor(db, limiter(), challenge, "000000", IP),
      ),
    );

    // Nur fünf Versuche werden geprüft, alle weiteren finden die
    // Vor-Anmeldung schon beendet vor.
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM login_failures WHERE username_lower = 'anna'",
    );
    expect(rows[0].count).toBe(5);
    expect(results.filter((r) => r.status === "invalid")).toHaveLength(4);
    expect(results.filter((r) => r.status === "expired")).toHaveLength(36);
  });

  it("locks the account at exactly the tenth of many simultaneous attempts on several Vor-Anmeldungen", async () => {
    const db = await freshDb();
    const { anna } = await annaWithTotp(db);
    const challenges = await Promise.all(
      Array.from({ length: 4 }, () =>
        createChallenge(db, anna.id, "zweiter-faktor"),
      ),
    );

    await Promise.all(
      challenges.flatMap((challenge) =>
        Array.from({ length: 10 }, () =>
          verifySecondFactor(db, limiter(), challenge, "000000", IP),
        ),
      ),
    );

    expect(
      (await kinds(db)).filter((k) => k === "anmeldung-fehlgeschlagen"),
    ).toHaveLength(10);
    expect(
      (await kinds(db)).filter((k) => k === "anmeldung-gesperrt"),
    ).toHaveLength(1);
  });

  it("refuses without checking once the IP limit for this account is used up", async () => {
    const db = await freshDb();
    const { secret, challenge } = await annaWithTotp(db);
    const strict = new LoginRateLimiter(2, 1000, 60_000);
    for (let i = 0; i < 2; i++) {
      await verifySecondFactor(db, strict, challenge, "000000", IP);
    }
    expect(
      await verifySecondFactor(db, strict, challenge, currentCode(secret), IP),
    ).toEqual({ status: "rate-limited" });
    expect(await kinds(db)).not.toContain("anmeldung-erfolgreich");
  });

  it("refuses even the right code while the account is locked", async () => {
    const db = await freshDb();
    const { secret, challenge } = await annaWithTotp(db);
    await db.query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', now() + interval '10 minutes')",
    );
    expect(
      await verifySecondFactor(
        db,
        limiter(),
        challenge,
        currentCode(secret),
        IP,
      ),
    ).toEqual({ status: "locked" });
    expect(await kinds(db)).not.toContain("anmeldung-erfolgreich");
  });

  it("accepts the right code on a known device while the account is locked", async () => {
    const db = await freshDb();
    const { anna, secret, challenge } = await annaWithTotp(db);
    const device = newDeviceToken();
    await rememberDevice(db, device, anna.id);
    await db.query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', now() + interval '10 minutes')",
    );
    expect(
      await verifySecondFactor(db, limiter(), challenge, "000000", IP, device),
    ).toEqual({ status: "invalid" });
    expect(
      await verifySecondFactor(
        db,
        limiter(),
        challenge,
        currentCode(secret),
        IP,
        device,
      ),
    ).toMatchObject({ status: "ok" });
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM login_failures",
    );
    expect(rows[0].count).toBe(0);
  });

  it("refuses an unknown or expired Vor-Anmeldung", async () => {
    const db = await freshDb();
    expect(
      await verifySecondFactor(db, limiter(), "kein-token", "123456", IP),
    ).toEqual({
      status: "expired",
    });
  });
});
