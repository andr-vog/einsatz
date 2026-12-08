import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  later: [] as (() => Promise<unknown>)[],
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/server", () => ({
  after: (fn: () => Promise<unknown>) => {
    state.later.push(fn);
  },
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { listPasskeys } from "@/server/auth/passkeys";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { findUserById, findUserByUsername } from "@/server/auth/users";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { enrollPasskey } from "@/test/passkey";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const {
  createAccountAction,
  setAccountActiveAction,
  resetPasswordAction,
  setRoleAction,
  unlockAccountAction,
  resetTwoFactorAction,
} = actions;

const PASSWORD = "a-good-password";
const NEW_PASSWORD = "brand-new-password";
const NOT_TEXT = "Das Passwort muss Text sein.";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  await actAs("admin");
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: [
    "createAccountAction",
    "setRoleAction",
    "resetPasswordAction",
    "setAccountActiveAction",
    "deleteAccountAction",
    "unlockAccountAction",
    "resetTwoFactorAction",
    "setEmailAction",
    "createSetupLinkAction",
    "revokeSetupLinkAction",
    "removePasskeyAction",
    "convertToHelferAction",
  ],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    createAccountAction: [
      rejects(
        "a Nutzername as a number",
        "Der Nutzername muss Text sein.",
        () => createAccountAction(7 as Bad, NEW_PASSWORD, "fuehrung"),
      ),
      rejects("a Nutzername of 201", tooLong("Der Nutzername", "200"), () =>
        createAccountAction(text(201), NEW_PASSWORD, "fuehrung"),
      ),
      rejects("a password of null", NOT_TEXT, () =>
        createAccountAction("anna", null as Bad, "fuehrung"),
      ),
      rejects("a password as a number", NOT_TEXT, () =>
        createAccountAction("anna", 7 as Bad, "fuehrung"),
      ),
      rejects('the role "root"', "Unbekannte Rolle.", () =>
        createAccountAction("anna", NEW_PASSWORD, "root" as Bad),
      ),
    ],
    convertToHelferAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        actions.convertToHelferAction(NOT_A_UUID, {}),
      ),
      rejects("no names", "Vorname und Nachname sind Pflicht.", (f) =>
        actions.convertToHelferAction(f.userId, {
          firstName: "",
          lastName: "",
          organizationalUnitId: f.userId,
        }),
      ),
      rejects(
        "a Führung account",
        "Nur Konten mit der alten Rolle Mitarbeit oder Einsatzleiter mobil lassen sich in Helfer umwandeln.",
        (f) =>
          actions.convertToHelferAction(f.userId, {
            firstName: "A",
            lastName: "B",
            organizationalUnitId: f.userId,
          }),
      ),
    ],
    setRoleAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        setRoleAction(NOT_A_UUID, "admin"),
      ),
      rejects('the role "root"', "Unbekannte Rolle.", (f) =>
        setRoleAction(f.userId, "root" as Bad),
      ),
    ],
    resetPasswordAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        resetPasswordAction(NOT_A_UUID, NEW_PASSWORD),
      ),
      rejects("a password as a number", NOT_TEXT, (f) =>
        resetPasswordAction(f.userId, 7 as Bad),
      ),
    ],
    setEmailAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        actions.setEmailAction(NOT_A_UUID, "a@example.org"),
      ),
      rejects("no e-mail address", "„kaputt“ ist keine E-Mail-Adresse.", (f) =>
        actions.setEmailAction(f.userId, "kaputt"),
      ),
      rejects("an address as a number", "Ungültige E-Mail-Adresse.", (f) =>
        actions.setEmailAction(f.userId, 7 as Bad),
      ),
    ],
    resetTwoFactorAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        resetTwoFactorAction(NOT_A_UUID),
      ),
      rejects(
        "an account without 2FA",
        "Für dieses Konto ist keine Zwei-Faktor-Anmeldung eingerichtet.",
        (f) => resetTwoFactorAction(f.userId),
      ),
    ],
    unlockAccountAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        unlockAccountAction(NOT_A_UUID),
      ),
      rejects(
        "an account that is not locked",
        "Das Konto ist nicht gesperrt.",
        (f) => unlockAccountAction(f.userId),
      ),
    ],
    createSetupLinkAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        actions.createSetupLinkAction(NOT_A_UUID),
      ),
      rejects(
        "an account of another role",
        "Einrichtungslinks gibt es nur für Funktionskonten; alle anderen legen Passkeys auf ihrer Kontoseite an.",
        (f) => actions.createSetupLinkAction(f.userId),
      ),
    ],
    revokeSetupLinkAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        actions.revokeSetupLinkAction(NOT_A_UUID),
      ),
      rejects(
        "an account without an open link",
        "Es gibt keinen offenen Einrichtungslink.",
        (f) => actions.revokeSetupLinkAction(f.userId),
      ),
    ],
    removePasskeyAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        actions.removePasskeyAction(NOT_A_UUID, NOT_A_UUID),
      ),
      rejects("a non-UUID Passkey-ID", INVALID_ID, (f) =>
        actions.removePasskeyAction(f.userId, NOT_A_UUID),
      ),
      rejects("a passkey that does not exist", "Passkey nicht gefunden.", (f) =>
        actions.removePasskeyAction(
          f.userId,
          "00000000-0000-4000-8000-000000000000",
        ),
      ),
    ],
    setAccountActiveAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        setAccountActiveAction(NOT_A_UUID, false),
      ),
      rejects('active as "no"', "„Aktiv“ muss ja oder nein sein.", (f) =>
        setAccountActiveAction(f.userId, "no" as Bad),
      ),
    ],
    deleteAccountAction: [
      rejects("a non-UUID Konto-ID", INVALID_ID, () =>
        actions.deleteAccountAction(NOT_A_UUID),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("createAccountAction", () => {
  it.each(["admin", "fuehrung"] as const)(
    "creates an account with the role %s",
    async (role) => {
      expect(await createAccountAction("bob", PASSWORD, role)).toEqual({});

      expect(await findUserByUsername(db, "bob")).toMatchObject({ role });
    },
  );
});

describe("a Funktionskonto", () => {
  it("is created without a start password and gets a setup link", async () => {
    expect(await createAccountAction("el", "", "funktion")).toEqual({});
    const el = await findUserByUsername(db, "el");
    const link = await actions.createSetupLinkAction(el!.id);
    expect(link).toEqual({
      token: expect.stringMatching(/^[\w-]{43}$/),
      expiresAt: expect.any(String),
    });
  });
});

describe("removePasskeyAction", () => {
  it("removes another account's passkey in the admin's name", async () => {
    await createAccountAction("bob", PASSWORD, "fuehrung");
    const bob = (await findUserByUsername(db, "bob"))!;
    const passkey = await enrollPasskey(db, bob);

    expect(await actions.removePasskeyAction(bob.id, passkey.id)).toEqual({});
    expect(await listPasskeys(db, bob.id)).toEqual([]);
  });
});

describe("the admin's own account", () => {
  async function ownId() {
    const me = await findUserBySessionToken(db, state.token ?? "");
    if (!me) throw new Error("not signed in");
    return me.id;
  }

  it("keeps its role: an admin changes it through another admin", async () => {
    await createAccountAction("vize", PASSWORD, "admin");
    const id = await ownId();
    expect(await setRoleAction(id, "fuehrung")).toEqual({
      error:
        "Die eigene Rolle lässt sich nicht ändern; das macht ein anderer Admin.",
    });
    expect((await findUserById(db, id))?.role).toBe("admin");
  });

  it("gets no password reset; the own password changes on the Konto page with the current one", async () => {
    const id = await ownId();
    expect(await resetPasswordAction(id, NEW_PASSWORD)).toEqual({
      error:
        "Das eigene Passwort lässt sich hier nicht zurücksetzen; bitte auf der Kontoseite ändern.",
    });
  });
});

describe("setAccountActiveAction", () => {
  it("deactivates and reactivates an account in the admin's name", async () => {
    await createAccountAction("bob", PASSWORD, "fuehrung");
    const bob = await findUserByUsername(db, "bob");

    expect(await setAccountActiveAction(bob!.id, false)).toEqual({});
    expect(await findUserByUsername(db, "bob")).toMatchObject({
      active: false,
    });
    expect(await setAccountActiveAction(bob!.id, true)).toEqual({});
    expect(await findUserByUsername(db, "bob")).toMatchObject({ active: true });
  });
});

describe("deleteAccountAction", () => {
  it("deletes a deactivated account in the admin's name, and refuses an active one", async () => {
    await createAccountAction("bob", PASSWORD, "fuehrung");
    const bob = (await findUserByUsername(db, "bob"))!;

    expect(await actions.deleteAccountAction(bob.id)).toEqual({
      error: "Nur ein deaktiviertes Konto lässt sich löschen.",
    });
    await setAccountActiveAction(bob.id, false);
    expect(await actions.deleteAccountAction(bob.id)).toEqual({});
    expect(await findUserById(db, bob.id)).toBeNull();
  });
});

describe("unlockAccountAction", () => {
  it("lifts the lock of another account in the admin's name", async () => {
    await createAccountAction("bob", PASSWORD, "fuehrung");
    const bob = await findUserByUsername(db, "bob");
    await db.query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('bob', now() + interval '10 minutes')",
    );

    expect(await unlockAccountAction(bob!.id)).toEqual({});
    expect(
      (await db.query("SELECT 1 FROM login_locks WHERE username_lower = 'bob'"))
        .rows,
    ).toEqual([]);
  });
});

describe("setEmailAction", () => {
  it("sets the address of a Führung account and tells the previous one afterwards", async () => {
    await actAs("admin");
    expect(await createAccountAction("anna", PASSWORD, "fuehrung")).toEqual({});
    const anna = await findUserByUsername(db, "anna");
    if (!anna) throw new Error("anna fehlt");
    state.later = [];
    expect(await actions.setEmailAction(anna.id, "anna@example.org")).toEqual(
      {},
    );
    expect(await actions.setEmailAction(anna.id, "neu@example.org")).toEqual(
      {},
    );
    const { rows } = await db.query("SELECT email FROM users WHERE id = $1", [
      anna.id,
    ]);
    expect(rows[0].email).toBe("neu@example.org");
    expect(state.later).toHaveLength(2);
  });
});
