import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutgoingMail } from "@/server/archive/archive-mail";
import type { Db } from "@/server/db/db";
import { forgetServiceKeys } from "@/server/settings/service-keys";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string }>(),
  later: [] as (() => Promise<unknown>)[],
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.23" }),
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
vi.mock("next/server", () => ({
  after: (fn: () => Promise<unknown>) => {
    state.later.push(fn);
  },
}));

import { authenticate } from "@/server/auth/login";
import { hashPassword } from "@/server/auth/password";
import {
  RESET_LINK_INVALID,
  requestPasswordReset,
  SECOND_FACTOR_NEEDED,
} from "@/server/auth/password-reset";
import { insertUser } from "@/server/auth/users";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { enrollPasskey } from "@/test/passkey";
import { signIn } from "@/test/sign-in";
import { enableTotp } from "@/test/totp";
import * as actions from "./actions";
import { AFTER_RESET } from "./actions";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", { value: await signIn(db, caller) });
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.cookieJar.clear();
  state.later = [];
  vi.stubEnv("SMTP_HOST", "mail.example.org");
  vi.stubEnv("SMTP_FROM", "lage@example.org");
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

expectEveryActionRequiresLogin(actions, {
  public: [
    "resetPasswordAction",
    "resetPasskeyOptionsAction",
    "resetPasswordWithPasskeyAction",
  ],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    resetPasswordAction: [
      rejects("a made-up link", RESET_LINK_INVALID, () =>
        actions.resetPasswordAction("erfunden", "ein-neues-passwort"),
      ),
      rejects("a link as a number", RESET_LINK_INVALID, () =>
        actions.resetPasswordAction(42 as Bad, "ein-neues-passwort"),
      ),
    ],
    resetPasskeyOptionsAction: [
      rejects("a made-up link", RESET_LINK_INVALID, () =>
        actions.resetPasskeyOptionsAction("erfunden"),
      ),
    ],
    resetPasswordWithPasskeyAction: [
      rejects("a made-up link", RESET_LINK_INVALID, () =>
        actions.resetPasswordWithPasskeyAction(
          "erfunden",
          "ein-neues-passwort",
          { id: "x" },
        ),
      ),
    ],
  },
  { db: () => db, actAs },
);

async function annaWithLink() {
  const anna = await insertUser(db, {
    username: "anna",
    passwordHash: await hashPassword("das-alte-passwort"),
    role: "fuehrung",
  });
  await db.query("UPDATE users SET email = 'anna@example.org' WHERE id = $1", [
    anna.id,
  ]);
  const sent: OutgoingMail[] = [];
  await requestPasswordReset(db, "anna", "192.0.2.1", async (_c, mail) => {
    sent.push(mail);
  });
  const token = /passwort-neu\/(\S+)/.exec(sent[0].text)?.[1] ?? "";
  return { anna, token };
}

describe("resetting the password", () => {
  it("sets it, sends to the login and tells the address afterwards", async () => {
    const { token } = await annaWithLink();
    await expect(
      actions.resetPasswordAction(token, "ein-neues-passwort", ""),
    ).rejects.toMatchObject({ redirectTo: AFTER_RESET });
    expect(await authenticate(db, "anna", "ein-neues-passwort")).not.toBeNull();
    expect(state.later).toHaveLength(1);
  });

  it("needs the code of an account with TOTP", async () => {
    const { anna, token } = await annaWithLink();
    await enableTotp(db, anna.id);
    expect(
      await actions.resetPasswordAction(token, "ein-neues-passwort"),
    ).toEqual({ error: SECOND_FACTOR_NEEDED });
    expect(state.later).toEqual([]);
  });

  it("offers a passkey only to an account with one", async () => {
    const { anna, token } = await annaWithLink();
    expect(await actions.resetPasskeyOptionsAction(token)).toEqual({
      error: RESET_LINK_INVALID,
    });
    await enrollPasskey(db, anna);
    expect(
      (await actions.resetPasskeyOptionsAction(token)).options?.challenge,
    ).toEqual(expect.any(String));
  });
});
