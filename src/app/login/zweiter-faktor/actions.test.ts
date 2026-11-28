import { generateSync } from "otplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string; options?: unknown }>(),
  // Je Test eine eigene Adresse, damit das prozessweite IP-Limit nicht von
  // einem Test in den nächsten reicht.
  ip: "192.168.17.42",
  ipCount: 0,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": state.ip }),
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
import { loginRateLimiter } from "@/server/auth/rate-limit-instance";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { confirmTotpEnrollment, startTotpEnrollment } from "@/server/auth/totp";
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

const { secondFactorAction } = actions;
const db = () => state.db as Db;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", { value: await signIn(db(), caller) });
};

beforeEach(async () => {
  state.db = await freshDb();
  state.cookieJar.clear();
  state.ipCount += 1;
  state.ip = `192.168.17.${state.ipCount}`;
});

expectEveryActionRequiresLogin(actions, {
  public: ["secondFactorAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    secondFactorAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        secondFactorAction({}, "code=1" as Bad),
      ),
      rejects("a code as a file", "Der Code muss Text sein.", () =>
        secondFactorAction({}, form({ code: aFile() })),
      ),
      rejects("no Vor-Anmeldung", LOGIN_EXPIRED, () =>
        secondFactorAction({}, form({ code: "123456" })),
      ),
    ],
  },
  { db, actAs },
);

describe("secondFactorAction", () => {
  async function annaAtTheSecondStep() {
    const anna = await insertUser(db(), {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    const { secret } = await startTotpEnrollment(db(), anna.id);
    const earlier = new Date(Date.now() - 60_000);
    await confirmTotpEnrollment(
      db(),
      anna.id,
      generateSync({ secret, epoch: Math.floor(earlier.getTime() / 1000) }),
      earlier,
    );
    state.cookieJar.set("einsatz_login", {
      value: await createChallenge(db(), anna.id, "zweiter-faktor"),
    });
    return { anna, secret };
  }
  const submit = async (code: string) => {
    try {
      return await secondFactorAction({}, form({ code }));
    } catch (error) {
      return error as { redirectTo?: string };
    }
  };

  it("signs the browser in with the right code, ends the Vor-Anmeldung and records the method", async () => {
    const { anna, secret } = await annaAtTheSecondStep();

    expect(
      await submit(
        generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
      ),
    ).toMatchObject({ redirectTo: "/operations" });

    expect(state.cookieJar.get("einsatz_login")).toBeUndefined();
    const token = state.cookieJar.get("einsatz_session")?.value ?? "";
    expect(await findUserBySessionToken(db(), token)).toMatchObject({
      id: anna.id,
    });
    expect((await listSystemLogEntries(db()))[0]).toMatchObject({
      kind: "anmeldung-erfolgreich",
      text: "Anmeldung von „anna“ mit Passwort und TOTP",
    });
  });

  it("says a wrong code is wrong, and after 5 that the login has to start again", async () => {
    await annaAtTheSecondStep();
    for (let i = 0; i < 4; i++) {
      expect(await submit("000000")).toEqual({
        error: "Der Code stimmt nicht.",
      });
    }
    expect(await submit("000000")).toEqual({
      error: LOGIN_EXPIRED,
      restart: true,
    });
    expect(state.cookieJar.get("einsatz_login")).toBeUndefined();
    expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
  });

  it("refuses even the right code once the IP limit for the account is used up, but keeps the Vor-Anmeldung", async () => {
    const { secret } = await annaAtTheSecondStep();
    await submit("000000");
    // Weitere Fehlversuche derselben Adresse am selben Konto, etwa von der
    // Passwort-Anmeldung; zusammen fünf.
    for (let i = 0; i < 4; i++) {
      loginRateLimiter.tryReserve(state.ip, "anna");
    }
    expect(
      await submit(
        generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
      ),
    ).toEqual({
      error:
        "Zu viele Fehlversuche. Bitte einen Moment warten und erneut versuchen.",
    });
    expect(state.cookieJar.get("einsatz_login")).toBeDefined();
    expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
  });

  it("refuses the right code while the account is locked, with the general message", async () => {
    const { secret } = await annaAtTheSecondStep();
    await db().query(
      "INSERT INTO login_locks (username_lower, locked_until) VALUES ('anna', now() + interval '10 minutes')",
    );
    expect(
      await submit(
        generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
      ),
    ).toEqual({
      error:
        "Zu viele Fehlversuche. Bitte einen Moment warten und erneut versuchen.",
      restart: true,
    });
  });
});
