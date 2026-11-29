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
import { openSecret } from "@/server/auth/secret-box";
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
import { enableTotp } from "@/test/totp";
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
    const challenge = await createChallenge(db(), anna.id, "einrichtung");
    state.cookieJar.set("einsatz_login", { value: challenge });
    const { secret } = await pendingTotpEnrollment(db(), { challenge });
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
      redirectTo: "/rahmeneinsaetze",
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

  it("signs nobody in whose Vor-Anmeldung did not set TOTP up itself", async () => {
    const { anna } = await annaSettingUp();
    // Unterdessen richtet jemand anderes TOTP für das Konto ein.
    await enableTotp(db(), anna.id);

    await expect(finishEnrollmentAction()).rejects.toMatchObject({
      redirectTo: "/login",
    });
    expect((await db().query("SELECT 1 FROM sessions")).rows).toEqual([]);
  });

  it("never replaces a TOTP set up elsewhere in the meantime", async () => {
    const { anna, secret } = await annaSettingUp();
    const elsewhere = await enableTotp(db(), anna.id);

    expect(
      await confirmEnrollmentAction(
        {},
        form({
          code: generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
        }),
      ),
    ).toEqual({ error: LOGIN_EXPIRED, restart: true });
    const { rows } = await db().query<{ totp_secret: string }>(
      "SELECT totp_secret FROM users WHERE id = $1",
      [anna.id],
    );
    expect(
      openSecret(rows[0].totp_secret, `users.totp_secret:${anna.id}`),
    ).toBe(elsewhere.secret);
  });

  const lockAnna = () =>
    db().query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', now() + interval '10 minutes')",
    );

  it("sets nothing up while the account is locked", async () => {
    const { anna, secret } = await annaSettingUp();
    await lockAnna();
    expect(
      await confirmEnrollmentAction(
        {},
        form({
          code: generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
        }),
      ),
    ).toEqual({
      error:
        "Zu viele Fehlversuche. Bitte einen Moment warten und erneut versuchen.",
      restart: true,
    });
    expect(await hasTotp(db(), anna.id)).toBe(false);
  });

  it("signs nobody in who was locked between confirming and going on", async () => {
    const { secret } = await annaSettingUp();
    await confirmEnrollmentAction(
      {},
      form({
        code: generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
      }),
    );
    await lockAnna();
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
