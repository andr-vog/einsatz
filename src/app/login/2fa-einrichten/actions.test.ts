import { generateSync } from "otplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string; options?: unknown }>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "192.168.17.42" }),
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

import { createChallenge } from "@/server/auth/login-challenges";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { hasTotp, pendingTotpEnrollment } from "@/server/auth/totp";
import { insertUser } from "@/server/auth/users";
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
import { signIn } from "@/test/sign-in";
import { LOGIN_EXPIRED } from "../login-messages";
import * as actions from "./actions";

const { confirmEnrollmentAction, finishEnrollmentAction } = actions;
const db = () => state.db as Db;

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
  public: ["confirmEnrollmentAction", "finishEnrollmentAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    confirmEnrollmentAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        confirmEnrollmentAction({}, "code=1" as Bad),
      ),
      rejects("a code as a file", "Der Code muss Text sein.", () =>
        confirmEnrollmentAction({}, form({ code: aFile() })),
      ),
      rejects("no Vor-Anmeldung", LOGIN_EXPIRED, () =>
        confirmEnrollmentAction({}, form({ code: "123456" })),
      ),
    ],
    finishEnrollmentAction: "takes no input",
  },
  { db, actAs },
);

describe("confirmEnrollmentAction", () => {
  async function annaSettingUp() {
    const anna = await insertUser(db(), {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    const { secret } = await pendingTotpEnrollment(db(), anna.id);
    state.cookieJar.set("einsatz_login", {
      value: await createChallenge(db(), anna.id, "einrichtung"),
    });
    return { anna, secret };
  }

  it("turns TOTP on and hands out the recovery codes, touching no cookie so the page stays to show them", async () => {
    const { anna, secret } = await annaSettingUp();
    const before = new Map(state.cookieJar);

    const result = await confirmEnrollmentAction(
      {},
      form({
        code: generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
      }),
    );

    expect(result.recoveryCodes).toHaveLength(10);
    expect(await hasTotp(db(), anna.id)).toBe(true);
    expect(state.cookieJar).toEqual(before);
    expect((await db().query("SELECT 1 FROM sessions")).rows).toEqual([]);
  });

  it("signs the browser in once the codes are noted, and records the login", async () => {
    const { anna, secret } = await annaSettingUp();
    await confirmEnrollmentAction(
      {},
      form({
        code: generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
      }),
    );

    await expect(finishEnrollmentAction()).rejects.toMatchObject({
      redirectTo: "/operations",
    });

    expect(state.cookieJar.get("einsatz_login")).toBeUndefined();
    const token = state.cookieJar.get("einsatz_session")?.value ?? "";
    expect(await findUserBySessionToken(db(), token)).toMatchObject({
      id: anna.id,
    });
    expect(
      (await listSystemLogEntries(db())).map((e) => e.kind).toReversed(),
    ).toEqual(["2fa-eingerichtet", "anmeldung-erfolgreich"]);
  });

  it("signs nobody in before TOTP is set up, or without a Vor-Anmeldung", async () => {
    await annaSettingUp();
    await expect(finishEnrollmentAction()).rejects.toMatchObject({
      redirectTo: "/login",
    });
    state.cookieJar.clear();
    await expect(finishEnrollmentAction()).rejects.toMatchObject({
      redirectTo: "/login",
    });
    expect((await db().query("SELECT 1 FROM sessions")).rows).toEqual([]);
  });

  it("says a wrong code is wrong, and after 5 that the login has to start again", async () => {
    await annaSettingUp();
    for (let i = 0; i < 4; i++) {
      expect(
        await confirmEnrollmentAction({}, form({ code: "000000" })),
      ).toEqual({
        error:
          "Der Code stimmt nicht. Bitte den aktuellen Code der App eingeben.",
      });
    }
    expect(await confirmEnrollmentAction({}, form({ code: "000000" }))).toEqual(
      {
        error: LOGIN_EXPIRED,
        restart: true,
      },
    );
    expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
  });
});
