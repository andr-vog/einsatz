import { describe, expect, it, vi } from "vitest";
import type { Queryable } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import { attemptLogin, authenticate, createSession } from "./login";
import { hashPassword } from "./password";
import { LoginRateLimiter } from "./rate-limit";
import {
  findUserBySessionToken,
  insertSession,
  recordSessionUse,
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
    const down: Queryable = {
      query: () => Promise.reject(new Error("database down")),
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

  it("records a successful login with the shortened IP address", async () => {
    const db = await freshDb();
    await seedAnna(db);
    await attemptLogin(
      db,
      new LoginRateLimiter(),
      IP,
      "ANNA",
      "a-good-password",
    );
    expect(await logged(db)).toEqual([
      {
        kind: "anmeldung-erfolgreich",
        actor: "anna",
        text: "Anmeldung von „anna“ mit Passwort",
        ip: "192.168.17.0",
      },
    ]);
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

  async function failTimes(
    db: Queryable,
    limiter: LoginRateLimiter,
    n: number,
  ) {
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

  it("forgets earlier failures after a successful login", async () => {
    const db = await freshDb();
    await seedAnna(db);
    const limiter = generous();
    await failTimes(db, limiter, 9);
    await attemptLogin(db, limiter, IP, "anna", "a-good-password");
    await failTimes(db, limiter, 9);

    expect(
      await attemptLogin(db, limiter, IP, "anna", "a-good-password"),
    ).toMatchObject({ status: "ok" });
  });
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
