import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  clearFailures,
  confirmFailure,
  LOCK_AFTER_FAILURES,
  LOCK_DURATION_MS,
  lockedUntil,
  pruneExpiredFailures,
  recordFailure,
  releaseFailure,
  reserveFailure,
  unlockAccount,
  unlockAccountByName,
} from "./account-lock";
import { insertUser } from "./users";

const T0 = new Date("2026-11-28T10:00:00Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

async function fail(db: Db, username: string, times: number, at = T0) {
  let lockedNow = false;
  for (let i = 0; i < times; i++) {
    lockedNow = (await recordFailure(db, username, at)).lockedNow;
  }
  return lockedNow;
}

describe("the Kontosperre", () => {
  it("locks a Nutzername for 15 minutes after 10 failures within 15 minutes", async () => {
    const db = await freshDb();
    expect(LOCK_AFTER_FAILURES).toBe(10);
    expect(LOCK_DURATION_MS).toBe(15 * 60_000);

    expect(await fail(db, "anna", 9)).toBe(false);
    expect(await lockedUntil(db, "anna", T0)).toBeNull();
    expect(await fail(db, "anna", 1)).toBe(true);

    expect(await lockedUntil(db, "ANNA", minutes(14))).toEqual(minutes(15));
    expect(await lockedUntil(db, "anna", minutes(15))).toBeNull();
  });

  it("forgets failures older than 15 minutes", async () => {
    const db = await freshDb();
    await fail(db, "anna", 9, T0);
    expect(await fail(db, "anna", 1, minutes(16))).toBe(false);
    expect(await lockedUntil(db, "anna", minutes(16))).toBeNull();
  });

  it("starts counting afresh once a lock has run out", async () => {
    const db = await freshDb();
    await fail(db, "anna", 10, T0);
    expect(await fail(db, "anna", 1, minutes(15))).toBe(false);
    expect(await lockedUntil(db, "anna", minutes(15))).toBeNull();
  });

  it("forgets the failures after a successful login", async () => {
    const db = await freshDb();
    await fail(db, "anna", 9);
    await clearFailures(db, "Anna");
    expect(await fail(db, "anna", 1)).toBe(false);
  });

  it("counts each Nutzername on its own, known or not", async () => {
    const db = await freshDb();
    await fail(db, "anna", 10);
    expect(await lockedUntil(db, "bert", T0)).toBeNull();
    expect(await fail(db, "niemand", 10)).toBe(true);
  });
});

describe("unlockAccount", () => {
  async function lockedAnna() {
    const db = await freshDb();
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    await fail(db, "anna", 10, new Date());
    return { db, anna };
  }

  it("lifts the lock early and records it", async () => {
    const { db, anna } = await lockedAnna();

    await unlockAccount(db, anna.id, { id: "chef-id", username: "chef" });

    expect(await lockedUntil(db, "anna")).toBeNull();
    expect(await fail(db, "anna", 1, new Date())).toBe(false);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-entsperrt",
      actor: "chef",
      text: "Sperre der Passwort-Anmeldung von „anna“ aufgehoben",
    });
  });

  it("refuses an admin's own lock and an account that is not locked", async () => {
    const { db, anna } = await lockedAnna();
    await expect(
      unlockAccount(db, anna.id, { id: anna.id, username: "anna" }),
    ).rejects.toThrow(
      new ValidationError("Die eigene Sperre lässt sich nicht aufheben."),
    );
    await unlockAccount(db, anna.id, { id: "chef-id", username: "chef" });
    await expect(
      unlockAccount(db, anna.id, { id: "chef-id", username: "chef" }),
    ).rejects.toThrow("Das Konto ist nicht gesperrt.");
  });

  it("refuses an unknown Nutzer and a malformed ID", async () => {
    const db = await freshDb();
    const chef = { id: "chef-id", username: "chef" };
    await expect(
      unlockAccount(db, "00000000-0000-0000-0000-000000000099", chef),
    ).rejects.toThrow("Nutzer nicht gefunden.");
    await expect(unlockAccount(db, "kein-uuid", chef)).rejects.toThrow(
      "Ungültige ID.",
    );
  });
});

describe("unlockAccountByName", () => {
  it("lifts the lock of a Nutzername in any case, and records that it came from the command line", async () => {
    const db = await freshDb();
    await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "admin",
    });
    await fail(db, "anna", 10, new Date());

    await unlockAccountByName(db, "ANNA");

    expect(await lockedUntil(db, "anna")).toBeNull();
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-entsperrt",
      actor: null,
      text: "Sperre der Passwort-Anmeldung von „anna“ auf der Kommandozeile aufgehoben",
    });
  });

  it("refuses an unknown Nutzername and an account that is not locked", async () => {
    const db = await freshDb();
    await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "admin",
    });
    await expect(unlockAccountByName(db, "niemand")).rejects.toThrow(
      "Nutzer nicht gefunden.",
    );
    await expect(unlockAccountByName(db, "anna")).rejects.toThrow(
      "Das Konto ist nicht gesperrt.",
    );
  });
});

describe("reserveFailure", () => {
  const failureCount = async (db: Db) =>
    (
      await db.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM login_failures",
      )
    ).rows[0].count;

  it("counts an attempt before it is checked, and lets 10 through at most", async () => {
    const db = await freshDb();
    const reservations = await Promise.all(
      Array.from({ length: 25 }, () => reserveFailure(db, "Anna", T0)),
    );

    const granted = reservations.filter((r) => r !== null);
    expect(granted.map((r) => r.count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: LOCK_AFTER_FAILURES }, (_, i) => i + 1),
    );
    expect(await failureCount(db)).toBe(LOCK_AFTER_FAILURES);
  });

  it("takes back the attempt of a right password", async () => {
    const db = await freshDb();
    await fail(db, "anna", 3);
    const reservation = await reserveFailure(db, "anna", T0);
    if (!reservation) throw new Error("expected a reservation");

    await releaseFailure(db, reservation);

    expect(await failureCount(db)).toBe(3);
  });

  it("keeps the attempt of a wrong password and locks at the tenth", async () => {
    const db = await freshDb();
    await fail(db, "anna", 8);
    const ninth = await reserveFailure(db, "anna", T0);
    const tenth = await reserveFailure(db, "anna", T0);
    if (!ninth || !tenth) throw new Error("expected reservations");

    expect(await confirmFailure(db, ninth, T0)).toEqual({ lockedNow: false });
    expect(await confirmFailure(db, tenth, T0)).toEqual({ lockedNow: true });
    expect(await lockedUntil(db, "anna", T0)).toEqual(
      new Date(T0.getTime() + LOCK_DURATION_MS),
    );
    expect(await reserveFailure(db, "anna", minutes(1))).toBeNull();
  });
});

describe("confirmFailure among simultaneous attempts", () => {
  it("does not lock while the tenth attempt still in check turns out right", async () => {
    const db = await freshDb();
    const right = await reserveFailure(db, "anna", T0);
    const wrong = [];
    for (let i = 0; i < LOCK_AFTER_FAILURES - 1; i++) {
      wrong.push(await reserveFailure(db, "anna", T0));
    }
    if (!right || wrong.some((r) => r === null)) {
      throw new Error("expected reservations");
    }

    for (const reservation of wrong) {
      expect(
        await confirmFailure(db, reservation as NonNullable<typeof right>, T0),
      ).toEqual({ lockedNow: false });
    }
    await releaseFailure(db, right);

    expect(await lockedUntil(db, "anna", T0)).toBeNull();
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM login_failures",
    );
    expect(rows[0].count).toBe(LOCK_AFTER_FAILURES - 1);
  });
});

describe("pruneExpiredFailures", () => {
  it("forgets failures and locks that no longer count", async () => {
    const db = await freshDb();
    await fail(db, "anna", 3, T0);
    await fail(db, "bert", 10, T0);
    await fail(db, "carl", 2, minutes(10));

    await pruneExpiredFailures(db, minutes(20));

    const { rows: failures } = await db.query<{ username_lower: string }>(
      "SELECT username_lower FROM login_failures",
    );
    expect(failures.map((r) => r.username_lower)).toEqual(["carl", "carl"]);
    expect((await db.query("SELECT 1 FROM login_locks")).rows).toEqual([]);
  });
});
