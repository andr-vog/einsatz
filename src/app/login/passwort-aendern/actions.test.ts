import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string; options?: unknown }>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "192.168.18.1" }),
  cookies: async () => ({
    get: (name: string) => state.cookieJar.get(name),
    set: (name: string, value: string, options?: unknown) => {
      state.cookieJar.set(name, { value, options });
    },
    delete: (name: string | { name: string }) => {
      state.cookieJar.delete(typeof name === "string" ? name : name.name);
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { createAccount } from "@/server/auth/account-admin";
import { createChallenge, findChallenge } from "@/server/auth/login-challenges";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { findUserById, type Role } from "@/server/auth/users";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  aFile,
  type Bad,
  form,
  INVALID_FORM_DATA,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { insertHelferUser, signIn } from "@/test/sign-in";
import { enableTotp } from "@/test/totp";
import { LOGIN_EXPIRED } from "../login-messages";
import * as actions from "./actions";

const { replaceStartPasswordAction } = actions;
const db = () => state.db as Db;

const START = "start-passwort-1";
const OWN = "mein-eigenes-pw";

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", { value: await signIn(db(), caller) });
};

beforeEach(async () => {
  state.db = await freshDb();
  state.cookieJar.clear();
});

expectEveryActionRequiresLogin(actions, {
  public: ["replaceStartPasswordAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    replaceStartPasswordAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        replaceStartPasswordAction({}, "password=x" as Bad),
      ),
      rejects("a password as a file", "Das neue Passwort muss Text sein.", () =>
        replaceStartPasswordAction(
          {},
          form({ password: aFile(), repeat: OWN }),
        ),
      ),
      rejects("no Vor-Anmeldung", LOGIN_EXPIRED, () =>
        replaceStartPasswordAction({}, form({ password: OWN, repeat: OWN })),
      ),
    ],
  },
  { db, actAs },
);

describe("replaceStartPasswordAction", () => {
  /** Ein Helfer hat keine Pflicht zum zweiten Faktor. */
  async function anAccount(role: Role): Promise<{ id: string }> {
    if (role !== "helfer") {
      return createAccount(db(), { username: "anna", password: START, role });
    }
    const helfer = await insertHelferUser(
      db(),
      "anna",
      await hashPassword(START),
    );
    await db().query(
      "UPDATE users SET password_change_required = true WHERE id = $1",
      [helfer.id],
    );
    return helfer;
  }

  async function atTheChange(role: Role) {
    const user = await anAccount(role);
    state.cookieJar.set("einsatz_login", {
      value: await createChallenge(db(), user.id, "passwort-aendern"),
    });
    return user;
  }
  const submit = async (password: string, repeat = password) => {
    try {
      return await replaceStartPasswordAction({}, form({ password, repeat }));
    } catch (error) {
      return error as { redirectTo?: string };
    }
  };

  it("sets the own password and signs in an account without a second factor", async () => {
    const anna = await atTheChange("helfer");

    expect(await submit(OWN)).toMatchObject({ redirectTo: "/" });

    const stored = (await findUserById(db(), anna.id))!;
    expect(stored.passwordChangeRequired).toBe(false);
    expect(await verifyPassword(OWN, stored.passwordHash)).toBe(true);
    const token = state.cookieJar.get("einsatz_session")?.value ?? "";
    expect(await findUserBySessionToken(db(), token)).toMatchObject({
      id: anna.id,
    });
    expect(state.cookieJar.get("einsatz_login")).toBeUndefined();
    expect(
      (await listSystemLogEntries(db())).map((e) => e.text).slice(0, 2),
    ).toEqual([
      "Anmeldung von „anna“ mit Passwort",
      "Start-Passwort von „anna“ durch ein eigenes ersetzt",
    ]);
  });

  it("goes on to set up the second factor where it is required, only now", async () => {
    await atTheChange("fuehrung");

    expect(await submit(OWN)).toMatchObject({
      redirectTo: "/login/2fa-einrichten",
    });

    const token = state.cookieJar.get("einsatz_login")?.value ?? "";
    expect(await findChallenge(db(), token, "einrichtung")).not.toBeNull();
    expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
  });

  it("asks for the second factor where one is set up", async () => {
    const anna = await atTheChange("fuehrung");
    await enableTotp(db(), anna.id);

    expect(await submit(OWN)).toMatchObject({
      redirectTo: "/login/zweiter-faktor",
    });
  });

  it.each([
    [
      "a repeat that differs",
      OWN,
      `${OWN}!`,
      "Die beiden Passwörter stimmen nicht überein.",
    ],
    [
      "the start password again",
      START,
      START,
      "Das neue Passwort muss sich vom Start-Passwort unterscheiden.",
    ],
    [
      "a short password",
      "kurz",
      "kurz",
      "Das Passwort muss mindestens 12 Zeichen haben.",
    ],
  ])(
    "refuses %s and keeps the start password",
    async (_, password, repeat, error) => {
      const anna = await atTheChange("helfer");

      expect(await submit(password, repeat)).toEqual({ error });

      expect((await findUserById(db(), anna.id))!.passwordChangeRequired).toBe(
        true,
      );
      expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
    },
  );

  it("refuses a Vor-Anmeldung for another step", async () => {
    const anna = await anAccount("helfer");
    state.cookieJar.set("einsatz_login", {
      value: await createChallenge(db(), anna.id, "zweiter-faktor"),
    });

    expect(await submit(OWN)).toEqual({ error: LOGIN_EXPIRED, restart: true });
  });

  it("refuses while the account is locked, sending back to the login", async () => {
    await atTheChange("helfer");
    await db().query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', now() + interval '10 minutes')",
    );

    expect(await submit(OWN)).toEqual({
      error:
        "Zu viele Fehlversuche. Bitte einen Moment warten und erneut versuchen.",
      restart: true,
    });
    expect(state.cookieJar.get("einsatz_login")).toBeUndefined();
  });
});
