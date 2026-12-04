import { beforeEach, describe, expect, it, vi } from "vitest";
import { addPasskey, passkeyRegistrationOptions } from "@/server/auth/passkeys";
import { hashPassword } from "@/server/auth/password";
import { RATE_LIMITED_MESSAGE } from "@/server/auth/rate-limit";
import { loginRateLimiter } from "@/server/auth/rate-limit-instance";
import { findUserBySessionToken, insertSession } from "@/server/auth/sessions";
import { insertUser } from "@/server/auth/users";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import type { Db } from "@/server/db/db";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  aFile,
  type Bad,
  type BadCall,
  form,
  INVALID_FORM_DATA,
  rejects,
  text,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  PASSWORD as FIXTURE_PASSWORD,
  type Fixture,
} from "@/test/frame-operation-fixture";
import { signIn } from "@/test/sign-in";
import { SoftAuthenticator } from "@/test/soft-authenticator";
import { enableTotp } from "@/test/totp";

// The limiter is process-wide and never reset: each test uses its own address.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  forwardedFor: "",
  cookieJar: new Map<string, { value: string; options?: CookieOptions }>(),
}));

type CookieOptions = Record<string, unknown>;

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": state.forwardedFor }),
  cookies: async () => ({
    get: (name: string) => state.cookieJar.get(name),
    set: (name: string, value: string, options?: CookieOptions) => {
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

import * as actions from "./actions";

const { loginAction } = actions;

const PASSWORD = "a-good-password";
const INVALID =
  "Anmeldung fehlgeschlagen. Bitte Nutzername und Passwort prüfen.";
const PASSKEY_FAILED =
  "Anmeldung mit Passkey fehlgeschlagen. Ist der Passkey hier hinterlegt?";
const RATE_LIMITED =
  "Zu viele Fehlversuche. Bitte einen Moment warten und erneut versuchen.";

/** Forms the action cannot read; it answers before counting an attempt. */
const UNREADABLE_FORMS: BadCall[] = [
  rejects("no FormData", INVALID_FORM_DATA, () =>
    loginAction({}, "username=a" as Bad),
  ),
  rejects("a Nutzername as a file", "Der Nutzername muss Text sein.", () =>
    loginAction({}, form({ username: aFile(), password: FIXTURE_PASSWORD })),
  ),
  rejects("a password as a file", "Das Passwort muss Text sein.", () =>
    loginAction({}, form({ username: "anna", password: aFile() })),
  ),
];

let annaId: string;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", {
    value: await signIn(state.db as Db, caller),
  });
};

beforeEach(async () => {
  state.db = await freshDb();
  state.cookieJar.clear();
  // Mitarbeit ohne Pflicht zum zweiten Faktor: Das Passwort allein meldet an.
  ({ id: annaId } = await insertUser(state.db as Db, {
    username: "anna",
    passwordHash: await hashPassword(PASSWORD),
    role: "mitarbeit",
  }));
});

expectEveryActionRequiresLogin(actions, {
  public: ["loginAction", "passkeyLoginOptionsAction", "passkeyLoginAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    loginAction: [
      ...UNREADABLE_FORMS,
      rejects("a Nutzername longer than any account's", INVALID, () =>
        loginAction(
          {},
          form({ username: text(201), password: FIXTURE_PASSWORD }),
        ),
      ),
    ],
    passkeyLoginOptionsAction: "takes no input",
    passkeyLoginAction: [
      rejects("no answer of a device", PASSKEY_FAILED, () =>
        actions.passkeyLoginAction(null as Bad),
      ),
      rejects("an answer that is not an object", PASSKEY_FAILED, () =>
        actions.passkeyLoginAction("x" as Bad),
      ),
    ],
  },
  { db: () => state.db as Db, actAs },
);

async function login(ip: string, username: string, password: string) {
  state.forwardedFor = ip;
  const form = new FormData();
  form.set("username", username);
  form.set("password", password);
  try {
    return (await loginAction({}, form)).error;
  } catch (error) {
    if ((error as { redirectTo?: string }).redirectTo) return "redirected";
    throw error;
  }
}

function countOf(results: (string | undefined)[], value: string) {
  return results.filter((result) => result === value).length;
}

describe("loginAction input", () => {
  it.each(UNREADABLE_FORMS)(
    "counts no attempt and creates no session for $what",
    async ({ call }) => {
      state.forwardedFor = "198.51.100.30";
      const trackedBefore = loginRateLimiter.trackedKeyCount;

      await call(NO_FIXTURE);

      expect(loginRateLimiter.trackedKeyCount).toBe(trackedBefore);
      const { rows } = await (state.db as Db).query("SELECT 1 FROM sessions");
      expect(rows).toHaveLength(0);
    },
  );
});

describe("loginAction rate limit", () => {
  it("checks at most 5 concurrent wrong passwords for one username", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        login("198.51.100.1", "anna", "wrong-password!"),
      ),
    );
    expect(countOf(results, INVALID)).toBe(5);
    expect(countOf(results, RATE_LIMITED)).toBe(25);
  });

  it("checks at most 20 concurrent attempts from one IP across usernames", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        login("198.51.100.2", `user-${i}`, "wrong-password!"),
      ),
    );
    expect(countOf(results, INVALID)).toBe(20);
    expect(countOf(results, RATE_LIMITED)).toBe(10);
  });
});

describe("loginAction session", () => {
  const db = () => state.db as Db;
  const sessionCookie = () => state.cookieJar.get("einsatz_session")?.value;

  it("ends this browser's previous session on a new login, not another browser's", async () => {
    await insertSession(db(), {
      token: "other-browser",
      userId: annaId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(await login("198.51.100.10", "anna", PASSWORD)).toBe("redirected");
    const first = sessionCookie();

    expect(await login("198.51.100.10", "anna", PASSWORD)).toBe("redirected");
    const second = sessionCookie();

    expect(first).toBeDefined();
    expect(second).not.toBe(first);
    expect(await findUserBySessionToken(db(), first ?? "")).toBeNull();
    expect(await findUserBySessionToken(db(), second ?? "")).not.toBeNull();
    expect(await findUserBySessionToken(db(), "other-browser")).not.toBeNull();
  });

  it("keeps this browser's session when a new login fails", async () => {
    expect(await login("198.51.100.11", "anna", PASSWORD)).toBe("redirected");
    const token = sessionCookie() ?? "";

    expect(await login("198.51.100.11", "anna", "wrong-password!")).toBe(
      INVALID,
    );

    expect(await findUserBySessionToken(db(), token)).not.toBeNull();
  });
});

describe("loginAction with the Kontosperre", () => {
  async function lockAnna() {
    for (let i = 0; i < 10; i++) {
      await login(`198.51.100.${120 + i}`, "anna", "wrong-password!");
    }
  }

  it("lets a browser that signed in before in during a lock, but no other", async () => {
    expect(await login("198.51.100.140", "anna", PASSWORD)).toBe("redirected");
    const device = state.cookieJar.get("einsatz_geraet");
    expect(device).toBeDefined();
    // Jemand anderes, ohne dieses Gerät, sperrt das Konto.
    state.cookieJar.clear();
    await lockAnna();
    if (device) state.cookieJar.set("einsatz_geraet", device);

    expect(await login("198.51.100.141", "anna", PASSWORD)).toBe("redirected");

    state.cookieJar.delete("einsatz_geraet");
    expect(await login("198.51.100.142", "anna", PASSWORD)).toBe(
      RATE_LIMITED_MESSAGE,
    );
  });
});

describe("loginAction with a second factor", () => {
  const db = () => state.db as Db;
  const challengeCookie = () => state.cookieJar.get("einsatz_login");

  async function aUser(
    username: string,
    role: "admin" | "fuehrung" | "mitarbeit",
  ) {
    return insertUser(db(), {
      username,
      passwordHash: await hashPassword(PASSWORD),
      role,
    });
  }

  async function loginTo(username: string) {
    state.forwardedFor = "198.51.100.40";
    const form = new FormData();
    form.set("username", username);
    form.set("password", PASSWORD);
    try {
      return await loginAction({}, form);
    } catch (error) {
      return error as { redirectTo?: string };
    }
  }

  it.each(["admin", "fuehrung"] as const)(
    "sends %s without TOTP to set it up, without a session yet",
    async (role) => {
      await aUser("bert", role);
      expect(await loginTo("bert")).toMatchObject({
        redirectTo: "/login/2fa-einrichten",
      });
      expect(challengeCookie()).toMatchObject({
        options: expect.objectContaining({
          httpOnly: true,
          sameSite: "strict",
          path: "/login",
          maxAge: 15 * 60,
        }),
      });
      expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
      expect((await db().query("SELECT 1 FROM sessions")).rows).toHaveLength(0);
    },
  );

  it("sends Mitarbeit without TOTP to set it up once „2FA für alle“ is on", async () => {
    await db().query("UPDATE app_settings SET two_factor_for_all = true");
    expect(await loginTo("anna")).toMatchObject({
      redirectTo: "/login/2fa-einrichten",
    });
  });

  it("sends Mitarbeit without TOTP to the start page", async () => {
    expect(await loginTo("anna")).toMatchObject({ redirectTo: "/" });
    expect(state.cookieJar.get("einsatz_session")).toBeDefined();
  });

  it.each(["admin", "mitarbeit"] as const)(
    "sends %s with a start password to choose an own one first, before any second factor",
    async (role) => {
      const bert = await insertUser(db(), {
        username: "bert",
        passwordHash: await hashPassword(PASSWORD),
        role,
        passwordChangeRequired: true,
      });
      await enableTotp(db(), bert.id);

      expect(await loginTo("bert")).toMatchObject({
        redirectTo: "/login/passwort-aendern",
      });
      expect(challengeCookie()?.options).toMatchObject({ maxAge: 15 * 60 });
      expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
    },
  );

  it("asks anyone with TOTP for the second factor, Mitarbeit too", async () => {
    await enableTotp(db(), annaId);
    expect(await loginTo("anna")).toMatchObject({
      redirectTo: "/login/zweiter-faktor",
    });
    expect(challengeCookie()?.options).toMatchObject({ maxAge: 5 * 60 });
    expect(state.cookieJar.get("einsatz_session")).toBeUndefined();
  });
});

/** The calls in {@link UNREADABLE_FORMS} use no object of the fixture. */
const NO_FIXTURE = {} as Fixture;

describe("passkeyLoginAction", () => {
  async function withPasskey(role: "fuehrung" | "einsatzleiter_mobil") {
    const db = state.db as Db;
    const user = await insertUser(db, {
      username: "bernd",
      passwordHash: await hashPassword(PASSWORD),
      role,
    });
    const config = webauthnConfig();
    if (!config) throw new Error("Passkeys sind im Test aus.");
    const device = new SoftAuthenticator();
    await addPasskey(
      db,
      user,
      "iPhone",
      device.register(await passkeyRegistrationOptions(db, user, config)),
      config,
    );
    return { user, device };
  }

  async function passkeyLogin(device: SoftAuthenticator) {
    const { options } = await actions.passkeyLoginOptionsAction();
    if (!options) throw new Error("Passkeys sind im Test aus.");
    try {
      return await actions.passkeyLoginAction(device.authenticate(options));
    } catch (error) {
      const to = (error as { redirectTo?: string }).redirectTo;
      if (to) return { redirectTo: to };
      throw error;
    }
  }

  it("hands out at most 30 login challenges per address in five minutes", async () => {
    state.forwardedFor = "198.51.100.69";
    for (let i = 0; i < 30; i++) {
      expect(await actions.passkeyLoginOptionsAction()).toHaveProperty(
        "options",
      );
    }
    expect(await actions.passkeyLoginOptionsAction()).toEqual({
      error: "Zu viele Anmeldeversuche. Bitte einen Moment warten.",
    });
    state.forwardedFor = "198.51.100.70";
    expect(await actions.passkeyLoginOptionsAction()).toHaveProperty("options");
  });

  it("counts login challenges per IPv6 /48, not per /64", async () => {
    for (let i = 0; i < 30; i++) {
      state.forwardedFor = `2001:db8:77:${i.toString(16)}::1`;
      expect(await actions.passkeyLoginOptionsAction()).toHaveProperty(
        "options",
      );
    }
    state.forwardedFor = "2001:db8:77:ff::1";
    expect(await actions.passkeyLoginOptionsAction()).toEqual({
      error: "Zu viele Anmeldeversuche. Bitte einen Moment warten.",
    });
  });

  it("signs in without password and second factor, even for Führung with TOTP", async () => {
    state.forwardedFor = "198.51.100.61";
    const { user, device } = await withPasskey("fuehrung");
    await enableTotp(state.db as Db, user.id);

    expect(await passkeyLogin(device)).toEqual({ redirectTo: "/" });
    const session = state.cookieJar.get("einsatz_session");
    expect(
      await findUserBySessionToken(state.db as Db, session?.value ?? ""),
    ).toMatchObject({ id: user.id });
  });

  it("signs in Einsatzleiter mobil, who has no password login of their own", async () => {
    state.forwardedFor = "198.51.100.62";
    const { device } = await withPasskey("einsatzleiter_mobil");
    expect(await passkeyLogin(device)).toEqual({ redirectTo: "/" });
  });

  it("refuses a passkey the server does not know", async () => {
    state.forwardedFor = "198.51.100.63";
    expect(await passkeyLogin(new SoftAuthenticator())).toEqual({
      error: PASSKEY_FAILED,
    });
    expect(state.cookieJar.has("einsatz_session")).toBe(false);
  });
});
