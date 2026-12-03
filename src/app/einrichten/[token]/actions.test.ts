import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string }>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.90" }),
  cookies: async () => ({
    get: (name: string) => state.cookieJar.get(name),
    set: (name: string, value: string) => {
      state.cookieJar.set(name, { value });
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

import {
  createSetupLink,
  findSetupLink,
  SETUP_LINK_INVALID,
} from "@/server/auth/passkey-setup-links";
import { listPasskeys } from "@/server/auth/passkeys";
import { hashPassword } from "@/server/auth/password";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { insertUser, type User } from "@/server/auth/users";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import { SoftAuthenticator } from "@/test/soft-authenticator";
import * as actions from "./actions";

let db: Db;
let el: User;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", { value: await signIn(db, caller) });
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.cookieJar.clear();
  el = await insertUser(db, {
    username: "el-nord",
    passwordHash: await hashPassword("niemand-kennt-es"),
    role: "einsatzleiter_mobil",
  });
});

expectEveryActionRequiresLogin(actions, {
  public: ["setupOptionsAction", "completeSetupAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    setupOptionsAction: [
      rejects("a made-up token", SETUP_LINK_INVALID, () =>
        actions.setupOptionsAction("no-such-link"),
      ),
      rejects("a token as a number", SETUP_LINK_INVALID, () =>
        actions.setupOptionsAction(42 as Bad),
      ),
    ],
    completeSetupAction: [
      rejects("a made-up token", SETUP_LINK_INVALID, () =>
        actions.completeSetupAction("no-such-link", "Handy", {}),
      ),
      rejects("a token as a number", SETUP_LINK_INVALID, () =>
        actions.completeSetupAction(42 as Bad, "Handy", {}),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("setting up a passkey through the link", () => {
  it("adds the passkey, spends the link and signs this device in", async () => {
    const { token } = await createSetupLink(db, el.id, "chef");
    const started = await actions.setupOptionsAction(token);
    if (!started.options) throw new Error(started.error);
    const response = new SoftAuthenticator().register(started.options);

    await expect(
      actions.completeSetupAction(token, "Diensthandy", response),
    ).rejects.toMatchObject({ redirectTo: "/m" });

    expect(await listPasskeys(db, el.id)).toMatchObject([
      { name: "Diensthandy" },
    ]);
    expect(await findSetupLink(db, token)).toBeNull();
    const session = state.cookieJar.get("einsatz_session");
    expect(
      await findUserBySessionToken(db, session?.value ?? ""),
    ).toMatchObject({ id: el.id });
  });

  it("signs no one in when the device's answer is bad", async () => {
    const { token } = await createSetupLink(db, el.id, "chef");
    await actions.setupOptionsAction(token);
    expect(
      await actions.completeSetupAction(token, "Diensthandy", { id: "x" }),
    ).toEqual({
      error: "Der Passkey ließ sich nicht hinzufügen. Bitte erneut versuchen.",
    });
    expect(state.cookieJar.has("einsatz_session")).toBe(false);
  });
});
