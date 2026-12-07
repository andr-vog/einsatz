import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The browser's request headers and cookies, set per request.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string; options?: CookieOptions }>(),
  headers: {} as Record<string, string>,
}));

type CookieOptions = Record<string, unknown>;

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(state.headers),
  cookies: async () => ({
    get: (name: string) => state.cookieJar.get(name),
    set: (name: string, value: string, options?: CookieOptions) => {
      state.cookieJar.set(name, { value, options });
    },
    delete: (options: { name: string }) => {
      state.cookieJar.delete(options.name);
    },
  }),
}));

import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { aHelperAccount, aLeadAccount } from "@/test/patient-device";
import {
  clearLoginChallengeCookie,
  currentSessionEnd,
  getCurrentUser,
  knownDeviceToken,
  loginChallengeToken,
  requireFrameOperationRight,
  requireMobileView,
  requireRight,
  requireUser,
  setLoginChallengeCookie,
  setSessionCookie,
  signInBrowser,
} from "./current-user";
import { assignMember } from "./frame-operation-members";
import { isKnownDevice } from "./known-devices";
import { insertSession } from "./sessions";
import { insertUser, type Role } from "./users";

const HOUR = 60 * 60_000;
const LOGIN = Date.parse("2026-10-01T08:00:00Z");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(LOGIN);
  const db = await freshDb();
  state.db = db;
  const user = await insertUser(db, {
    username: "anna",
    passwordHash: "h",
    role: "fuehrung",
  });
  state.cookieJar.clear();
  state.cookieJar.set("einsatz_session", { value: "tok" });
  await insertSession(db, {
    token: "tok",
    userId: user.id,
    expiresAt: new Date(LOGIN + 30 * 24 * HOUR),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("getCurrentUser", () => {
  it.each([
    [
      "a page load",
      { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
    ],
    ["an action", { "next-action": "abc123", "sec-fetch-mode": "cors" }],
  ])("counts %s as use", async (_, headers) => {
    expect(await signedInAt(23 * HOUR, headers)).toBe(true);

    expect(await signedInAt(25 * HOUR)).toBe(true);
  });

  it("counts a request as use when the caller says so", async () => {
    expect(
      await signedInAt(23 * HOUR, { "sec-fetch-mode": "cors" }, true),
    ).toBe(true);

    expect(await signedInAt(25 * HOUR)).toBe(true);
  });

  it.each([
    [
      "an automatic reload after a change",
      { rsc: "1", "sec-fetch-mode": "cors" },
    ],
    [
      "the Live-Verbindung",
      { accept: "text/event-stream", "sec-fetch-mode": "cors" },
    ],
    [
      "an image overlay load",
      { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" },
    ],
    ["a request without Sec-Fetch-Mode", {}],
  ])("serves %s without counting it as use", async (_, headers) => {
    expect(await signedInAt(23 * HOUR, headers)).toBe(true);

    expect(await signedInAt(25 * HOUR)).toBe(false);
  });
});

describe("currentSessionEnd", () => {
  it("tells when this browser's session ends without further use", async () => {
    expect(await currentSessionEnd()).toEqual(
      new Date(LOGIN + (24 * 60 + 5) * 60_000),
    );
  });

  it("is null without a session", async () => {
    state.cookieJar.clear();
    expect(await currentSessionEnd()).toBeNull();
  });
});

describe("setSessionCookie", () => {
  const expiresAt = new Date(LOGIN + 30 * 24 * HOUR);

  it("names the cookie __Host-einsatz_session in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    state.cookieJar.clear();

    await setSessionCookie("tok", expiresAt);

    expect([...state.cookieJar.keys()]).toEqual(["__Host-einsatz_session"]);
    const { options } = state.cookieJar.get("__Host-einsatz_session") ?? {};
    expect(options).toMatchObject({ secure: true, path: "/" });
    expect(options).not.toHaveProperty("domain");
    expect(await getCurrentUser()).toMatchObject({ username: "anna" });
  });

  it("keeps the name einsatz_session, without Secure, outside production", async () => {
    state.cookieJar.clear();

    await setSessionCookie("tok", expiresAt);

    expect([...state.cookieJar.keys()]).toEqual(["einsatz_session"]);
    expect(state.cookieJar.get("einsatz_session")?.options).toMatchObject({
      secure: false,
      path: "/",
    });
  });
});

describe("signInBrowser and the known device", () => {
  async function anna() {
    const { rows } = await (state.db as Db).query<{ id: string }>(
      "SELECT id FROM users WHERE username = 'anna'",
    );
    return { id: rows[0].id, username: "anna" };
  }

  it("remembers this browser as a known device of the account, for 90 days", async () => {
    const user = await anna();
    await signInBrowser(user, "192.0.2.1", "Passwort");

    const token = await knownDeviceToken();
    expect(token).toBeTruthy();
    expect(state.cookieJar.get("einsatz_geraet")?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 90 * 24 * 60 * 60,
    });
    expect(await isKnownDevice(state.db as Db, token, user.id)).toBe(true);
  });

  it("keeps the token of a browser already known, for several accounts", async () => {
    const user = await anna();
    const bert = await insertUser(state.db as Db, {
      username: "bert",
      passwordHash: "h",
      role: "fuehrung",
    });
    await signInBrowser(user, "192.0.2.1", "Passwort");
    const token = await knownDeviceToken();
    await signInBrowser(bert, "192.0.2.1", "Passkey");

    expect(await knownDeviceToken()).toBe(token);
    expect(await isKnownDevice(state.db as Db, token, user.id)).toBe(true);
    expect(await isKnownDevice(state.db as Db, token, bert.id)).toBe(true);
  });

  it("names the cookie __Host-einsatz_geraet in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await signInBrowser(await anna(), "192.0.2.1", "Passwort");
    expect(state.cookieJar.get("__Host-einsatz_geraet")?.options).toMatchObject(
      { secure: true, path: "/" },
    );
  });
});

describe("the Vor-Anmeldung cookie", () => {
  it("is __Secure-einsatz_login in production: Secure, httpOnly, strict, only under /login, 5 minutes", async () => {
    vi.stubEnv("NODE_ENV", "production");
    state.cookieJar.clear();

    await setLoginChallengeCookie("vor", "zweiter-faktor");

    expect([...state.cookieJar.keys()]).toEqual(["__Secure-einsatz_login"]);
    expect(state.cookieJar.get("__Secure-einsatz_login")?.options).toEqual({
      httpOnly: true,
      sameSite: "strict",
      secure: true,
      path: "/login",
      maxAge: 300,
    });
    expect(await loginChallengeToken()).toBe("vor");
    await clearLoginChallengeCookie();
    expect(state.cookieJar.size).toBe(0);
  });

  it("is einsatz_login, without Secure, outside production", async () => {
    state.cookieJar.clear();

    await setLoginChallengeCookie("vor", "einrichtung");

    expect([...state.cookieJar.keys()]).toEqual(["einsatz_login"]);
    expect(state.cookieJar.get("einsatz_login")?.options).toMatchObject({
      secure: false,
      // Die Pflicht-Einrichtung gilt 15 Minuten, das Cookie ebenso lange.
      maxAge: 900,
    });
    expect(await loginChallengeToken()).toBe("vor");
  });
});

/** Whether a request `sinceLogin` after the login, with `headers`, is signed in. */
async function signedInAt(
  sinceLogin: number,
  headers: Record<string, string> = {},
  recordUse?: boolean,
): Promise<boolean> {
  vi.setSystemTime(LOGIN + sinceLogin);
  state.headers = headers;
  return (await getCurrentUser({ recordUse })) !== null;
}

describe("role checks", () => {
  const db = () => state.db as Db;

  async function signInAs(role: Role, username = `u-${role}`) {
    const user = await insertUser(db(), { username, passwordHash: "h", role });
    await insertSession(db(), {
      token: `tok-${username}`,
      userId: user.id,
      expiresAt: new Date(LOGIN + HOUR),
    });
    state.cookieJar.set("einsatz_session", { value: `tok-${username}` });
    return user;
  }

  it("sends Einsatzleiter mobil away from the full application", async () => {
    await signInAs("einsatzleiter_mobil");
    await expect(requireUser()).rejects.toMatchObject({ redirectTo: "/m" });
  });

  it("lets a role through that has the right and sends others to the overview", async () => {
    await signInAs("fuehrung");
    await expect(requireRight("stammdaten-pflegen")).resolves.toMatchObject({
      role: "fuehrung",
    });
    await expect(requireRight("nutzer-verwalten")).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });
  });

  it("lets Mitarbeit into an assigned Rahmeneinsatz only", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const helper = await signInAs("mitarbeit");
    await expect(
      requireFrameOperationRight("einsätze-mitarbeiten", op.id),
    ).rejects.toMatchObject({ redirectTo: "/uebersicht" });

    await assignMember(db(), op.id, helper.id, "anna");

    await expect(
      requireFrameOperationRight("einsätze-mitarbeiten", op.id),
    ).resolves.toMatchObject({ id: helper.id });
    await expect(
      requireFrameOperationRight("einsätze-führen", op.id),
    ).rejects.toMatchObject({ redirectTo: "/uebersicht" });
  });

  it("sends a Helfer to Mein Dienst unless it is in the Führung of a Rahmeneinsatz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const other = await insertFrameOperation(db(), {
      name: "Andere",
      description: null,
    });
    const onVehicle = await aHelperAccount(db(), op.id);
    state.cookieJar.set("einsatz_session", { value: onVehicle.token });
    await expect(requireUser()).rejects.toMatchObject({ redirectTo: "/h" });

    const { token } = await aLeadAccount(db(), op.id, "fuehrungsassistenz");
    state.cookieJar.set("einsatz_session", { value: token });

    await expect(requireUser()).resolves.toMatchObject({ role: "helfer" });
    await expect(
      requireFrameOperationRight("einsätze-mitarbeiten", op.id),
    ).resolves.toMatchObject({ role: "helfer" });
    await expect(
      requireFrameOperationRight("einsatz-leiten", op.id),
    ).rejects.toMatchObject({ redirectTo: "/uebersicht" });
    await expect(
      requireFrameOperationRight("einsätze-mitarbeiten", other.id),
    ).rejects.toMatchObject({ redirectTo: "/uebersicht" });
    await expect(requireRight("einsätze-führen")).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });
  });

  it("opens the mobile view to all who see a Lage, a Helfer only from the Führung", async () => {
    for (const role of [
      "einsatzleiter_mobil",
      "admin",
      "fuehrung",
      "mitarbeit",
    ] as const) {
      const user = await signInAs(role);
      await expect(requireMobileView()).resolves.toMatchObject({
        id: user.id,
      });
    }

    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    state.cookieJar.set("einsatz_session", {
      value: (await aHelperAccount(db(), op.id)).token,
    });
    await expect(requireMobileView()).rejects.toMatchObject({
      redirectTo: "/h",
    });
    state.cookieJar.set("einsatz_session", {
      value: (await aLeadAccount(db(), op.id)).token,
    });
    await expect(requireMobileView()).resolves.toMatchObject({
      role: "helfer",
    });

    state.cookieJar.clear();
    await expect(requireMobileView()).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });

  it("sends an anonymous caller to the login", async () => {
    state.cookieJar.clear();
    await expect(requireRight("einsätze-mitarbeiten")).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });
});
