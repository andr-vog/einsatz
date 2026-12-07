import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createHelfer } from "@/server/helfer/helfer";
import { appendEntry, listEntries } from "@/server/journal/journal";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb, raceBehindLock } from "@/test/db";
import { enrollPasskey } from "@/test/passkey";
import { POLICY_USERNAME, REFUSED_PASSWORDS } from "@/test/refused-passwords";
import {
  changePassword,
  confirmCurrentPassword,
  createAccount,
  deleteAccount,
  FUNCTION_ACCOUNT_FIXED,
  HELFER_ELSEWHERE,
  removePasskeyOf,
  replaceStartPassword,
  resetPassword,
  setAccountActive,
  setRole,
} from "./account-admin";
import {
  LOCK_AFTER_FAILURES,
  lockedUntil,
  recordFailure,
} from "./account-lock";
import { assignMember, isMember } from "./frame-operation-members";
import { createChallenge } from "./login-challenges";
import { listPasskeys } from "./passkeys";
import { hashPassword, verifyPassword } from "./password";
import { LoginRateLimiter, RATE_LIMITED_MESSAGE } from "./rate-limit";
import { findUserBySessionToken, insertSession } from "./sessions";
import {
  countAdmins,
  findUserById,
  findUserByUsername,
  insertUser,
  listUsers,
} from "./users";

// Die Nutzerverwaltung nimmt, was der Client schickt – die Typen hier lügen absichtlich.
// biome-ignore lint/suspicious/noExplicitAny: bewusst falsch getypte Eingaben
type Bad = any;

const inAnHour = () => new Date(Date.now() + 60 * 60_000);

const TAKEN = "Dieser Nutzername ist bereits vergeben.";
const WRONG_CURRENT = "Das aktuelle Passwort ist nicht korrekt.";

async function seedAdmin(
  db: Awaited<ReturnType<typeof freshDb>>,
  username = "chef",
) {
  return insertUser(db, {
    username,
    passwordHash: await hashPassword("admin-secret-1"),
    role: "admin",
  });
}

/** The user anna, with the password "a-good-password". */
function createAnna(db: Db) {
  return createAccount(db, {
    username: "anna",
    password: "a-good-password",
    role: "fuehrung",
  });
}

const CHEF = { id: "00000000-0000-0000-0000-00000000c4ef", username: "chef" };

async function logged(db: Db) {
  return (await listSystemLogEntries(db))
    .map(({ kind, actor, text }) => ({ kind, actor, text }))
    .reverse();
}

describe("createAccount", () => {
  it("creates a user with a hashed password and role", async () => {
    const db = await freshDb();
    const created = await createAnna(db);
    expect(created.role).toBe("fuehrung");
    const found = await findUserByUsername(db, "anna");
    expect(await verifyPassword("a-good-password", found!.passwordHash)).toBe(
      true,
    );
  });

  it("stores a Nutzername of 200 characters, trimmed", async () => {
    const db = await freshDb();
    const username = "x".repeat(200);

    await createAccount(db, {
      username: ` ${username} `,
      password: "a-good-password",
      role: "fuehrung",
    });

    expect(await findUserByUsername(db, username)).toMatchObject({ username });
  });

  it("refuses a username that differs from an existing one only in case", async () => {
    const db = await freshDb();
    await seedAdmin(db, "anna");

    await expect(
      createAccount(db, {
        username: "Anna",
        password: "a-good-password",
        role: "fuehrung",
      }),
    ).rejects.toThrow(new ValidationError(TAKEN));
    expect((await listUsers(db)).map((u) => u.username)).toEqual(["anna"]);
  });

  it("creates exactly one account for two concurrent requests differing in case", async () => {
    const db = await freshDb();
    const create = (username: string) =>
      createAccount(db, {
        username,
        password: "a-good-password",
        role: "fuehrung",
      });

    const results = await Promise.allSettled([create("bob"), create("Bob")]);

    expect(results.filter((r) => r.status === "rejected")).toEqual([
      { status: "rejected", reason: new ValidationError(TAKEN) },
    ]);
    const bobs = (await listUsers(db)).filter(
      (u) => u.username.toLowerCase() === "bob",
    );
    expect(bobs).toHaveLength(1);
  });

  it.each(REFUSED_PASSWORDS)(
    "refuses a password $rule and creates nothing",
    async ({ password, message }) => {
      const db = await freshDb();

      await expect(
        createAccount(db, {
          username: POLICY_USERNAME,
          password,
          role: "fuehrung",
        }),
      ).rejects.toThrow(new ValidationError(message));
      expect(await findUserByUsername(db, POLICY_USERNAME)).toBeNull();
    },
  );

  it("rejects a too-short password and creates nothing", async () => {
    const db = await freshDb();
    await expect(
      createAccount(db, {
        username: "anna",
        password: "short",
        role: "fuehrung",
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await findUserByUsername(db, "anna")).toBeNull();
  });

  it.each([
    [
      "a number as Nutzername",
      7,
      "a-good-password",
      "Der Nutzername muss Text sein.",
    ],
    [
      "a Nutzername of 201 characters",
      "x".repeat(201),
      "a-good-password",
      "Der Nutzername darf höchstens 200 Zeichen lang sein.",
    ],
    [
      "a Nutzername of 201 characters once trimmed",
      ` ${"x".repeat(201)} `,
      "a-good-password",
      "Der Nutzername darf höchstens 200 Zeichen lang sein.",
    ],
    ["a number as password", "bert", 7, "Das Passwort muss Text sein."],
  ])(
    "refuses a new account with %s",
    async (_, username, password, message) => {
      const db = await freshDb();
      await seedAdmin(db);

      await expect(
        createAccount(db, {
          username: username as Bad,
          password: password as Bad,
          role: "fuehrung",
        }),
      ).rejects.toThrow(new ValidationError(message));

      expect(await listUsers(db)).toHaveLength(1);
    },
  );
});

describe("Helfer in the user administration", () => {
  it("neither creates a Helfer nor changes a role to or from Helfer", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await expect(
      createAccount(db, {
        username: "hanna",
        password: "a-good-password",
        role: "helfer",
      }),
    ).rejects.toThrow(HELFER_ELSEWHERE);
    await expect(setRole(db, anna.id, "helfer", "chef")).rejects.toThrow(
      HELFER_ELSEWHERE,
    );
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "chef",
    );
    const helfer = await createHelfer(
      db,
      {
        firstName: "Vico",
        lastName: "Vogelgesang",
        organizationalUnitId: unit.id,
        email: null,
      },
      "chef",
    );
    await expect(setRole(db, helfer.id, "fuehrung", "chef")).rejects.toThrow(
      HELFER_ELSEWHERE,
    );
  });
});

describe("setRole (last-admin protection)", () => {
  it("promotes a user to admin", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await setRole(db, anna.id, "admin", "chef");
    expect((await findUserById(db, anna.id))?.role).toBe("admin");
  });

  it("blocks demoting the last remaining admin", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db);
    await expect(
      setRole(db, chef.id, "fuehrung", "chef"),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await findUserById(db, chef.id))?.role).toBe("admin");
  });

  it("allows demoting an admin while another admin remains", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db, "chef");
    await seedAdmin(db, "vize");
    await setRole(db, chef.id, "fuehrung", "chef");
    expect((await findUserById(db, chef.id))?.role).toBe("fuehrung");
    expect(await countAdmins(db)).toBe(1);
  });

  it("keeps one admin when the last two are demoted at once", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db, "chef");
    const vize = await seedAdmin(db, "vize");

    const results = await raceBehindLock(
      db,
      "SELECT id FROM users FOR UPDATE",
      [
        () => setRole(db, chef.id, "fuehrung", "chef"),
        () => setRole(db, vize.id, "fuehrung", "chef"),
      ],
    );

    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await countAdmins(db)).toBe(1);
  });

  it("ends the Nutzer's sessions and records the change, but not a role it already has", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await insertSession(db, {
      token: "anna-tok",
      userId: anna.id,
      expiresAt: inAnHour(),
    });

    await setRole(db, anna.id, "fuehrung", "chef");
    expect(await findUserBySessionToken(db, "anna-tok")).not.toBeNull();
    await setRole(db, anna.id, "mitarbeit", "chef");

    expect(await findUserBySessionToken(db, "anna-tok")).toBeNull();
    expect((await logged(db)).at(-1)).toEqual({
      kind: "nutzer-rolle-geändert",
      actor: "chef",
      text: "Rolle von „anna“ von Führung auf Mitarbeit geändert",
    });
    expect(
      (await logged(db)).filter((e) => e.kind === "nutzer-rolle-geändert"),
    ).toHaveLength(1);
  });

  it("creates Einsatzleiter mobil without a start password, so only a passkey logs in", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const el = await createAccount(
      db,
      { username: "el", password: "", role: "einsatzleiter_mobil" },
      "chef",
    );
    expect(el.role).toBe("einsatzleiter_mobil");
    expect(await verifyPassword("", el.passwordHash)).toBe(false);
  });

  it("creates a display as a Funktionskonto without a start password", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const tv = await createAccount(
      db,
      { username: "ELW-Anzeige", password: "", role: "funktion" },
      "chef",
    );
    expect(tv.role).toBe("funktion");
    expect(await verifyPassword("", tv.passwordHash)).toBe(false);
    const { rows } = await db.query<{ device_kind: string }>(
      "SELECT device_kind FROM users WHERE id = $1",
      [tv.id],
    );
    expect(rows[0].device_kind).toBe("anzeige");
  });

  it("creates a UHS-Tablet, and refuses an unknown device kind", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const tablet = await createAccount(
      db,
      {
        username: "UHS-Tablet-1",
        password: "",
        role: "funktion",
        deviceKind: "uhs",
      },
      "chef",
    );
    const { rows } = await db.query<{ device_kind: string }>(
      "SELECT device_kind FROM users WHERE id = $1",
      [tablet.id],
    );
    expect(rows[0].device_kind).toBe("uhs");
    await expect(
      createAccount(
        db,
        {
          username: "x",
          password: "",
          role: "funktion",
          deviceKind: "toaster",
        },
        "chef",
      ),
    ).rejects.toThrow(new ValidationError("Unbekannte Geräteart."));
  });

  it("never changes the role of a Funktionskonto, nor gives it to a person", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    const tv = await createAccount(
      db,
      { username: "ELW-Anzeige", password: "", role: "funktion" },
      "chef",
    );
    const fixed = new ValidationError(FUNCTION_ACCOUNT_FIXED);
    await expect(setRole(db, tv.id, "fuehrung", "chef")).rejects.toThrow(fixed);
    await expect(setRole(db, anna.id, "funktion", "chef")).rejects.toThrow(
      fixed,
    );
  });

  it("changes a role to Einsatzleiter mobil", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await setRole(db, anna.id, "einsatzleiter_mobil", "chef");
    expect((await findUserById(db, anna.id))?.role).toBe("einsatzleiter_mobil");
  });

  it("refuses an unknown role", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db);

    await expect(
      setRole(db, chef.id, "superadmin" as Bad, "chef"),
    ).rejects.toThrow(new ValidationError("Unbekannte Rolle."));
  });
});

describe("setRole and passkeys", () => {
  it("removes the account's passkeys, so the new role starts without devices added under the old one", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await enrollPasskey(db, anna);

    await setRole(db, anna.id, "admin", "chef");

    expect(await listPasskeys(db, anna.id)).toEqual([]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-rolle-geändert",
      text: "Rolle von „anna“ von Führung auf Admin geändert, 1 Passkey entfernt",
    });
  });
});

describe("removePasskeyOf (admin)", () => {
  it("removes one passkey, ends the account's sessions and logs the admin", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    const lost = await enrollPasskey(db, anna, "Diensthandy");
    await enrollPasskey(db, anna, "Laptop");
    await insertSession(db, {
      token: "anna-session",
      userId: anna.id,
      expiresAt: inAnHour(),
    });

    await removePasskeyOf(db, anna.id, lost.id, "chef");

    expect((await listPasskeys(db, anna.id)).map((p) => p.name)).toEqual([
      "Laptop",
    ]);
    expect(await findUserBySessionToken(db, "anna-session")).toBeNull();
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-passkey-entfernt",
      actor: "chef",
      text: "Passkey „Diensthandy“ von „anna“ entfernt",
    });
  });

  it("refuses a passkey of another account and an unknown account", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    const chef = await seedAdmin(db);
    const passkey = await enrollPasskey(db, anna);

    await expect(
      removePasskeyOf(db, chef.id, passkey.id, "chef"),
    ).rejects.toThrow(new ValidationError("Passkey nicht gefunden."));
    await expect(
      removePasskeyOf(db, randomUUID(), passkey.id, "chef"),
    ).rejects.toThrow(new ValidationError("Nutzer nicht gefunden."));
    await expect(
      removePasskeyOf(db, "kein-uuid", passkey.id, "chef"),
    ).rejects.toThrow(new ValidationError("Ungültige ID."));
    expect(await listPasskeys(db, anna.id)).toHaveLength(1);
  });
});

describe("resetPassword", () => {
  it("sets a new hashed password", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await resetPassword(db, anna.id, "brand-new-pass", "chef");
    expect(
      await verifyPassword(
        "brand-new-pass",
        (await findUserById(db, anna.id))!.passwordHash,
      ),
    ).toBe(true);
  });

  it("rejects a too-short new password", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await expect(
      resetPassword(db, anna.id, "short", "chef"),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("refuses a number as new password", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db);

    await expect(resetPassword(db, chef.id, 7 as Bad, "chef")).rejects.toThrow(
      new ValidationError("Das Passwort muss Text sein."),
    );
  });

  it.each(REFUSED_PASSWORDS)(
    "refuses a password $rule and keeps the old one",
    async ({ password, message }) => {
      const db = await freshDb();
      const user = await seedAdmin(db, POLICY_USERNAME);

      await expect(
        resetPassword(db, user.id, password, "chef"),
      ).rejects.toThrow(new ValidationError(message));
      expect(await passwordIs(db, user.id, "admin-secret-1")).toBe(true);
    },
  );

  it("revokes the user's open sessions", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await insertSession(db, {
      token: "anna-session",
      userId: anna.id,
      expiresAt: inAnHour(),
    });

    await resetPassword(db, anna.id, "brand-new-pass", "chef");

    expect(await findUserBySessionToken(db, "anna-session")).toBeNull();
  });

  it("removes the account's passkeys, so a device someone else added no longer logs in", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await enrollPasskey(db, anna, "iPhone");
    await enrollPasskey(db, anna, "Laptop");

    await resetPassword(db, anna.id, "brand-new-pass", "chef");

    expect(await listPasskeys(db, anna.id)).toEqual([]);
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "nutzer-passwort-zurückgesetzt",
      text: "Passwort von „anna“ zurückgesetzt, 2 Passkeys entfernt",
    });
  });
});

describe("changePassword (self-service)", () => {
  it("changes the password when the current one is correct and revokes sessions", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await insertSession(db, {
      token: "anna-session",
      userId: anna.id,
      expiresAt: inAnHour(),
    });

    await changePassword(
      db,
      new LoginRateLimiter(),
      "10.0.0.1",
      anna.id,
      "a-good-password",
      "brand-new-pass",
    );

    const stored = (await findUserById(db, anna.id))!.passwordHash;
    expect(await verifyPassword("brand-new-pass", stored)).toBe(true);
    expect(await findUserBySessionToken(db, "anna-session")).toBeNull();
  });

  it("counts wrong current passwords toward the account lock, which then stops even the right one", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    // Großzügiges IP-Limit: hier geht es um die Sperre des Kontos.
    const limiter = new LoginRateLimiter(100, 100);
    for (let i = 0; i < LOCK_AFTER_FAILURES; i++) {
      await expect(
        changePassword(db, limiter, "10.0.0.1", anna.id, "wrong-one", "x"),
      ).rejects.toThrow(new ValidationError(WRONG_CURRENT));
    }

    expect(await lockedUntil(db, "anna")).not.toBeNull();
    await expect(
      changePassword(
        db,
        limiter,
        "10.0.0.1",
        anna.id,
        "a-good-password",
        "brand-new-pass",
      ),
    ).rejects.toThrow(new ValidationError(RATE_LIMITED_MESSAGE));
    expect(await passwordIs(db, anna.id, "a-good-password")).toBe(true);
    expect((await logged(db)).slice(-2)).toEqual([
      {
        kind: "anmeldung-fehlgeschlagen",
        actor: "anna",
        text: "Bestätigung des Passworts von „anna“ fehlgeschlagen",
      },
      {
        kind: "anmeldung-gesperrt",
        actor: "anna",
        text: "Passwort-Anmeldung von „anna“ nach 10 Fehlversuchen für 15 Minuten gesperrt",
      },
    ]);
  });

  it("does not count a right current password", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    const limiter = new LoginRateLimiter(100, 100);
    for (let i = 0; i < LOCK_AFTER_FAILURES - 1; i++) {
      await expect(
        changePassword(db, limiter, "10.0.0.1", anna.id, "wrong-one", "x"),
      ).rejects.toThrow();
    }
    await confirmCurrentPassword(
      db,
      limiter,
      "10.0.0.1",
      anna.id,
      "a-good-password",
    );
    expect(await lockedUntil(db, "anna")).toBeNull();
  });

  it("keeps the own passkeys", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await enrollPasskey(db, anna);

    await changePassword(
      db,
      new LoginRateLimiter(),
      "10.0.0.1",
      anna.id,
      "a-good-password",
      "brand-new-pass",
    );

    expect(await listPasskeys(db, anna.id)).toHaveLength(1);
  });

  it("rejects a wrong current password and leaves password and sessions intact", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await insertSession(db, {
      token: "anna-session",
      userId: anna.id,
      expiresAt: inAnHour(),
    });

    await expect(
      changePassword(
        db,
        new LoginRateLimiter(),
        "10.0.0.1",
        anna.id,
        "wrong-password",
        "brand-new-pass",
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    const stored = (await findUserById(db, anna.id))!.passwordHash;
    expect(await verifyPassword("a-good-password", stored)).toBe(true);
    expect(await findUserBySessionToken(db, "anna-session")).not.toBeNull();
  });

  it("refuses the 6th check of the current password, even the right one", async () => {
    const db = await freshDb();
    const { id } = await seedAdmin(db, "anna");
    const limiter = new LoginRateLimiter();
    const change = (current: string) =>
      changePassword(db, limiter, "10.0.0.1", id, current, "brand-new-pass");

    for (let i = 0; i < 5; i++) {
      await expect(change("wrong-password")).rejects.toThrow(
        new ValidationError(WRONG_CURRENT),
      );
    }

    await expect(change("admin-secret-1")).rejects.toThrow(
      new ValidationError(RATE_LIMITED_MESSAGE),
    );
    expect(await passwordIs(db, id, "admin-secret-1")).toBe(true);
  });

  it("does not count a successful change as a failure", async () => {
    const db = await freshDb();
    const { id } = await seedAdmin(db, "anna");
    const limiter = new LoginRateLimiter();
    const change = (current: string, next: string) =>
      changePassword(db, limiter, "10.0.0.1", id, current, next);
    for (let i = 0; i < 4; i++) {
      await expect(change("wrong-password", "brand-new-pass")).rejects.toThrow(
        new ValidationError(WRONG_CURRENT),
      );
    }

    await change("admin-secret-1", "brand-new-pass");
    await expect(change("wrong-password", "brand-new-pass")).rejects.toThrow(
      new ValidationError(WRONG_CURRENT),
    );
    await change("brand-new-pass", "third-password");

    expect(await passwordIs(db, id, "third-password")).toBe(true);
  });

  it.each(REFUSED_PASSWORDS)(
    "refuses a new password $rule and keeps the old one",
    async ({ password, message }) => {
      const db = await freshDb();
      const { id } = await seedAdmin(db, POLICY_USERNAME);

      await expect(
        changePassword(
          db,
          new LoginRateLimiter(),
          "10.0.0.1",
          id,
          "admin-secret-1",
          password,
        ),
      ).rejects.toThrow(new ValidationError(message));
      expect(await passwordIs(db, id, "admin-secret-1")).toBe(true);
    },
  );
});

describe("setAccountActive", () => {
  it("deactivates an account, ends its sessions, refuses its login and records it", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await insertSession(db, {
      token: "anna-tok",
      userId: anna.id,
      expiresAt: inAnHour(),
    });

    await setAccountActive(db, anna.id, false, CHEF);

    expect(await findUserById(db, anna.id)).toMatchObject({ active: false });
    expect(await findUserBySessionToken(db, "anna-tok")).toBeNull();
    expect((await logged(db)).at(-1)).toEqual({
      kind: "nutzer-deaktiviert",
      actor: "chef",
      text: "Nutzer „anna“ deaktiviert",
    });
  });

  it("reactivates an account and records it, once", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    await setAccountActive(db, anna.id, false, CHEF);

    await setAccountActive(db, anna.id, true, CHEF);
    await setAccountActive(db, anna.id, true, CHEF);

    expect(await findUserById(db, anna.id)).toMatchObject({ active: true });
    expect(
      (await logged(db)).filter((e) => e.kind === "nutzer-reaktiviert"),
    ).toHaveLength(1);
  });

  it("keeps the last active admin and the caller's own account active", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db);
    await expect(
      setAccountActive(db, chef.id, false, { id: randomUUID(), username: "x" }),
    ).rejects.toThrow(
      "Der letzte verbleibende Admin kann nicht deaktiviert werden.",
    );
    const vize = await seedAdmin(db, "vize");
    await expect(
      setAccountActive(db, vize.id, false, { id: vize.id, username: "vize" }),
    ).rejects.toThrow("Das eigene Konto lässt sich nicht deaktivieren.");
    expect(await countAdmins(db)).toBe(2);
  });

  it("leaves the deactivated user's ETB entries readable with their author snapshot", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await createAnna(db);
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "Lage",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    await setAccountActive(db, anna.id, false, CHEF);

    const [entry] = await listEntries(db, op.id);
    expect(entry).toMatchObject({ text: "Lage", author: "anna" });
  });
});

describe("deleteAccount", () => {
  async function deactivatedAnna(db: Db) {
    await seedAdmin(db);
    const anna = await createAnna(db);
    await setAccountActive(db, anna.id, false, CHEF);
    return anna;
  }

  it("deletes a deactivated account with everything that signs it in, and records it", async () => {
    const db = await freshDb();
    const anna = await deactivatedAnna(db);
    await enrollPasskey(db, anna);
    await createChallenge(db, anna.id, "zweiter-faktor");
    await recordFailure(db, "Anna");

    await deleteAccount(db, anna.id, CHEF);

    expect(await findUserById(db, anna.id)).toBeNull();
    expect(await listPasskeys(db, anna.id)).toEqual([]);
    for (const table of [
      "recovery_codes",
      "login_challenges",
      "webauthn_challenges",
      "passkeys",
      "passkey_setup_links",
      "known_devices",
      "sessions",
    ]) {
      const { rows } = await db.query(
        `SELECT 1 FROM ${table} WHERE user_id = $1`,
        [anna.id],
      );
      expect(rows, table).toEqual([]);
    }
    const { rows: failures } = await db.query(
      "SELECT 1 FROM login_failures WHERE username_lower = 'anna'",
    );
    expect(failures).toEqual([]);
    expect((await logged(db)).at(-1)).toEqual({
      kind: "nutzer-gelöscht",
      actor: "chef",
      text: "Nutzer „anna“ gelöscht; der Name bleibt in ETB und Protokollen und ist für neue Konten gesperrt",
    });
  });

  it("keeps the name in the ETB and the protocols, and no new account can take it", async () => {
    const db = await freshDb();
    const anna = await deactivatedAnna(db);
    const op = await insertFrameOperation(db, {
      name: "Hochwasser",
      description: null,
    });
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "Lage",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    await deleteAccount(db, anna.id, CHEF);

    const [entry] = await listEntries(db, op.id);
    expect(entry).toMatchObject({ text: "Lage", author: "anna" });
    expect(
      (await logged(db)).filter((e) => e.text.includes("„anna“")).length,
    ).toBeGreaterThan(1);
    for (const username of ["anna", "ANNA"]) {
      await expect(
        createAccount(db, {
          username,
          password: "a-good-password",
          role: "fuehrung",
        }),
      ).rejects.toThrow(TAKEN);
    }
  });

  it("ends the Zuweisungen still open, in the technisches Protokoll", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const carla = await createAccount(db, {
      username: "carla",
      password: "a-good-password",
      role: "mitarbeit",
    });
    await assignMember(db, op.id, carla.id, "chef");
    await db.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [
      carla.id,
    ]);

    await deleteAccount(db, carla.id, CHEF);

    expect(await isMember(db, op.id, carla.id)).toBe(false);
    expect((await listLogEntries(db, op.id)).at(-1)?.text).toBe(
      "Zuweisung von Nutzer „carla“ entzogen (Konto gelöscht)",
    );
  });

  it("refuses an active account, the caller's own and an unknown one", async () => {
    const db = await freshDb();
    const chef = await seedAdmin(db);
    const anna = await createAnna(db);

    await expect(deleteAccount(db, anna.id, CHEF)).rejects.toThrow(
      "Nur ein deaktiviertes Konto lässt sich löschen.",
    );
    await expect(
      deleteAccount(db, chef.id, { id: chef.id, username: "chef" }),
    ).rejects.toThrow("Das eigene Konto lässt sich nicht löschen.");
    await expect(deleteAccount(db, randomUUID(), CHEF)).rejects.toThrow(
      "Nutzer nicht gefunden.",
    );
    expect(await findUserById(db, anna.id)).not.toBeNull();
  });

  it("lets the database refuse a delete past the app, also of a deactivated account", async () => {
    const db = await freshDb();
    const anna = await deactivatedAnna(db);

    await expect(
      db.query("DELETE FROM users WHERE id = $1", [anna.id]),
    ).rejects.toThrow(/nur deaktiviert und über die Verwaltung/);
    await expect(db.query("TRUNCATE users CASCADE")).rejects.toThrow();
    await deleteAccount(db, anna.id, CHEF);
    await expect(db.query("DELETE FROM deleted_usernames")).rejects.toThrow(
      /bleiben gesperrt/,
    );
  });
});

describe("the Zuweisungen of a Mitarbeit", () => {
  async function assignedCarla(db: Db) {
    await seedAdmin(db);
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const carla = await createAccount(db, {
      username: "carla",
      password: "a-good-password",
      role: "mitarbeit",
    });
    await assignMember(db, op.id, carla.id, "chef");
    return { op, carla };
  }

  it("end when the role moves away from Mitarbeit, and stay ended when it comes back", async () => {
    const db = await freshDb();
    const { op, carla } = await assignedCarla(db);

    await setRole(db, carla.id, "fuehrung", "chef");
    await setRole(db, carla.id, "mitarbeit", "chef");

    expect(await isMember(db, op.id, carla.id)).toBe(false);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "mitarbeit-entzogen",
      actor: "chef",
      text: "Zuweisung von Nutzer „carla“ entzogen (Rolle geändert)",
    });
  });

  it("leave no Zuweisung behind when assigning and deactivating run at once", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const carla = await createAccount(db, {
      username: "carla",
      password: "a-good-password",
      role: "mitarbeit",
    });

    await raceBehindLock(
      db,
      `SELECT id FROM users WHERE id = '${carla.id}' FOR UPDATE`,
      [
        () => assignMember(db, op.id, carla.id, "anna"),
        () => setAccountActive(db, carla.id, false, CHEF),
      ],
    );

    expect(await findUserById(db, carla.id)).toMatchObject({ active: false });
    expect(await isMember(db, op.id, carla.id)).toBe(false);
  });

  it("logs one role change when two run at once", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const carla = await createAccount(db, {
      username: "carla",
      password: "a-good-password",
      role: "mitarbeit",
    });

    await raceBehindLock(
      db,
      `SELECT id FROM users WHERE id = '${carla.id}' FOR UPDATE`,
      [
        () => setRole(db, carla.id, "fuehrung", "chef"),
        () => setRole(db, carla.id, "fuehrung", "chef"),
      ],
    );

    expect(
      (await logged(db)).filter((e) => e.kind === "nutzer-rolle-geändert"),
    ).toHaveLength(1);
  });

  it("end when the account is deactivated, and stay ended when it is reactivated", async () => {
    const db = await freshDb();
    const { op, carla } = await assignedCarla(db);

    await setAccountActive(db, carla.id, false, CHEF);
    await setAccountActive(db, carla.id, true, CHEF);

    expect(await isMember(db, op.id, carla.id)).toBe(false);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "mitarbeit-entzogen",
      text: "Zuweisung von Nutzer „carla“ entzogen (Konto deaktiviert)",
    });
  });
});

describe("the Systemprotokoll of account changes", () => {
  it("records creating an account, resetting and changing a password", async () => {
    const db = await freshDb();
    const anna = await createAccount(
      db,
      { username: "anna", password: "a-good-password", role: "mitarbeit" },
      "chef",
    );
    await resetPassword(db, anna.id, "reset-password-1", "chef");
    await changePassword(
      db,
      new LoginRateLimiter(),
      "10.0.0.1",
      anna.id,
      "reset-password-1",
      "changed-password-1",
    );
    expect(await logged(db)).toEqual([
      {
        kind: "nutzer-angelegt",
        actor: "chef",
        text: "Nutzer „anna“ mit der Rolle Mitarbeit angelegt",
      },
      {
        kind: "nutzer-passwort-zurückgesetzt",
        actor: "chef",
        text: "Passwort von „anna“ zurückgesetzt",
      },
      {
        kind: "nutzer-passwort-geändert",
        actor: "anna",
        text: "Passwort von „anna“ selbst geändert",
      },
    ]);
  });
});

describe("refusing a Nutzer-ID that is not a UUID", () => {
  it.each([
    ["setting a role", (db: Db) => setRole(db, "user-1", "admin", "chef")],
    [
      "resetting a password",
      (db: Db) => resetPassword(db, "user-1", "a-good-password", "chef"),
    ],
    [
      "deactivating an account",
      (db: Db) => setAccountActive(db, "user-1", false, CHEF),
    ],
  ])("refuses %s", async (_, call) => {
    const db = await freshDb();
    await seedAdmin(db);

    await expect(call(db)).rejects.toThrow(
      new ValidationError("Ungültige ID."),
    );
  });
});

describe("refusing a Nutzer that no longer exists", () => {
  it.each([
    ["promoting", (db: Db, id: string) => setRole(db, id, "admin", "chef")],
    ["demoting", (db: Db, id: string) => setRole(db, id, "fuehrung", "chef")],
    [
      "resetting a password",
      (db: Db, id: string) => resetPassword(db, id, "a-good-password", "chef"),
    ],
  ])("refuses %s", async (_, call) => {
    const db = await freshDb();

    await expect(call(db, randomUUID())).rejects.toThrow(
      new ValidationError("Nutzer nicht gefunden."),
    );
  });
});

async function passwordIs(db: Db, id: string, password: string) {
  const user = await findUserById(db, id);
  return user !== null && (await verifyPassword(password, user.passwordHash));
}

describe("open Vor-Anmeldungen", () => {
  async function annaLoggingIn(db: Db) {
    const anna = await createAnna(db);
    await createChallenge(db, anna.id, "einrichtung");
    await createChallenge(db, anna.id, "zweiter-faktor");
    return anna;
  }
  const openChallenges = async (db: Db) =>
    (await db.query("SELECT 1 FROM login_challenges")).rows.length;

  it("end when an admin resets the password", async () => {
    const db = await freshDb();
    const anna = await annaLoggingIn(db);
    await resetPassword(db, anna.id, "brand-new-pass", "chef");
    expect(await openChallenges(db)).toBe(0);
  });

  it("end when the Nutzer changes the password", async () => {
    const db = await freshDb();
    const anna = await annaLoggingIn(db);
    await changePassword(
      db,
      new LoginRateLimiter(),
      "10.0.0.1",
      anna.id,
      "a-good-password",
      "brand-new-pass",
    );
    expect(await openChallenges(db)).toBe(0);
  });

  it("end with a new role", async () => {
    const db = await freshDb();
    const anna = await annaLoggingIn(db);
    await setRole(db, anna.id, "mitarbeit", "chef");
    expect(await openChallenges(db)).toBe(0);
  });

  it("end when the account is deactivated", async () => {
    const db = await freshDb();
    await seedAdmin(db);
    const anna = await annaLoggingIn(db);
    await setAccountActive(db, anna.id, false, CHEF);
    expect(await openChallenges(db)).toBe(0);
  });

  it("of others stay", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    const bert = await insertUser(db, {
      username: "bert",
      passwordHash: "x",
      role: "fuehrung",
    });
    await createChallenge(db, bert.id, "zweiter-faktor");
    await resetPassword(db, anna.id, "brand-new-pass", "chef");
    expect(await openChallenges(db)).toBe(1);
  });
});

describe("the start password", () => {
  const required = async (db: Db, id: string) =>
    (await findUserById(db, id))!.passwordChangeRequired;

  it("must be changed after the admin creates an account", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    expect(anna.passwordChangeRequired).toBe(true);
  });

  it("is not asked of Einsatzleiter mobil, who has no password", async () => {
    const db = await freshDb();
    const el = await createAccount(db, {
      username: "el",
      password: "",
      role: "einsatzleiter_mobil",
    });
    expect(el.passwordChangeRequired).toBe(false);
  });

  it("is asked again after the admin resets the password", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await changePassword(
      db,
      new LoginRateLimiter(),
      "10.0.0.1",
      anna.id,
      "a-good-password",
      "brand-new-pass",
    );
    expect(await required(db, anna.id)).toBe(false);

    await resetPassword(db, anna.id, "admin-chosen-pass", "chef");
    expect(await required(db, anna.id)).toBe(true);
  });

  it("is done once the user sets their own, which must differ from the start password", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);

    await expect(
      replaceStartPassword(db, anna.id, "a-good-password"),
    ).rejects.toThrow(
      new ValidationError(
        "Das neue Passwort muss sich vom Start-Passwort unterscheiden.",
      ),
    );
    await replaceStartPassword(db, anna.id, "annas-own-pass");

    const stored = (await findUserById(db, anna.id))!;
    expect(stored.passwordChangeRequired).toBe(false);
    expect(await verifyPassword("annas-own-pass", stored.passwordHash)).toBe(
      true,
    );
    expect((await logged(db)).at(-1)).toEqual({
      kind: "nutzer-passwort-geändert",
      actor: "anna",
      text: "Start-Passwort von „anna“ durch ein eigenes ersetzt",
    });
  });

  it("is applied to the password policy", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await expect(replaceStartPassword(db, anna.id, "kurz")).rejects.toThrow(
      ValidationError,
    );
    expect(await required(db, anna.id)).toBe(true);
  });

  it("cannot be replaced this way once it is the user's own", async () => {
    const db = await freshDb();
    const anna = await createAnna(db);
    await replaceStartPassword(db, anna.id, "annas-own-pass");

    await expect(
      replaceStartPassword(db, anna.id, "another-own-pass"),
    ).rejects.toThrow(
      new ValidationError("Das Passwort wurde schon geändert."),
    );
  });
});
