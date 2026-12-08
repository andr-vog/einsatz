import { generateSync } from "otplib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attemptLogin, authenticate, createSession } from "@/server/auth/login";
import { listPasskeys, PASSKEY_NOT_ADDED } from "@/server/auth/passkeys";
import { hashPassword } from "@/server/auth/password";
import { loginRateLimiter } from "@/server/auth/rate-limit-instance";
import {
  findUserBySessionToken,
  sessionHasSecondFactor,
} from "@/server/auth/sessions";
import { hasTotp } from "@/server/auth/totp";
import { insertUser, type User } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { hasDevicePin } from "@/server/patient-records/patient-devices";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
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
  INVALID_ID,
  NOT_A_UUID,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  PASSWORD as FIXTURE_PASSWORD,
  type Fixture,
} from "@/test/frame-operation-fixture";
import { signIn } from "@/test/sign-in";
import { SoftAuthenticator } from "@/test/soft-authenticator";

// The limiter is process-wide and never reset: each test uses its own address.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  forwardedFor: "",
  cookieJar: new Map<string, { value: string; options?: CookieOptions }>(),
  deletedCookies: [] as { name: string; options: CookieOptions }[],
  later: [] as (() => Promise<unknown>)[],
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
    delete: (cookie: string | ({ name: string } & CookieOptions)) => {
      const { name, ...options } =
        typeof cookie === "string" ? { name: cookie } : cookie;
      state.cookieJar.delete(name);
      state.deletedCookies.push({ name, options });
    },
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

import * as actions from "./actions";

const { changePasswordAction, logoutAction, logoutOtherSessionsAction } =
  actions;

const PASSWORD = "a-good-password";
const NEW_PASSWORD = "brand-new-password";
const RATE_LIMITED =
  "Zu viele Fehlversuche. Bitte einen Moment warten und erneut versuchen.";
const SESSION_COOKIE = "einsatz_session";

/** Forms the action cannot read; it answers before checking any password. */
const UNREADABLE_FORMS: BadCall[] = [
  rejects("no FormData", INVALID_FORM_DATA, () =>
    changePasswordAction({}, null as Bad),
  ),
  rejects("a FormData as text", INVALID_FORM_DATA, () =>
    changePasswordAction({}, "password=neu" as Bad),
  ),
  rejects(
    "a current password as a file",
    "Das aktuelle Passwort muss Text sein.",
    () =>
      changePasswordAction(
        {},
        form({ currentPassword: aFile(), password: NEW_PASSWORD }),
      ),
  ),
  rejects("a new password as a file", "Das neue Passwort muss Text sein.", () =>
    changePasswordAction(
      {},
      form({ currentPassword: FIXTURE_PASSWORD, password: aFile() }),
    ),
  ),
];

let db: Db;
let anna: User;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set(SESSION_COOKIE, { value: await signIn(db, caller) });
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.cookieJar.clear();
  state.deletedCookies = [];
  state.later = [];
  anna = await insertUser(db, {
    username: "anna",
    passwordHash: await hashPassword(PASSWORD),
    role: "fuehrung",
  });
  state.cookieJar.set(SESSION_COOKIE, {
    value: (await createSession(db, anna.id)).token,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

expectEveryActionRequiresLogin(actions, { public: ["logoutAction"], actAs });

expectBadCallsRejected(
  actions,
  {
    changePasswordAction: UNREADABLE_FORMS,
    logoutAction: "takes no input",
    logoutOtherSessionsAction: "takes no input",
    changeEmailAction: [
      rejects("no e-mail address", "„kaputt“ ist keine E-Mail-Adresse.", () =>
        actions.changeEmailAction("kaputt", FIXTURE_PASSWORD),
      ),
      rejects(
        "a current password that is not text",
        "Das aktuelle Passwort muss Text sein.",
        () => actions.changeEmailAction("a@example.org", 42 as Bad),
      ),
    ],
    startTotpSetupAction: [
      rejects(
        "a current password that is not text",
        "Das aktuelle Passwort muss Text sein.",
        () => actions.startTotpSetupAction(42 as Bad),
      ),
    ],
    confirmTotpSetupAction: codeCalls(actions.confirmTotpSetupAction),
    regenerateRecoveryCodesAction: confirmedCodeCalls(
      actions.regenerateRecoveryCodesAction,
    ),
    disableTotpAction: confirmedCodeCalls(actions.disableTotpAction),
    setDevicePinAction: [
      rejects(
        "a PIN that is not text",
        "Die PIN hat vier bis acht Ziffern.",
        () => actions.setDevicePinAction(42 as Bad),
      ),
      rejects("letters", "Die PIN hat vier bis acht Ziffern.", () =>
        actions.setDevicePinAction("12ab"),
      ),
      rejects("too short a PIN", "Die PIN hat vier bis acht Ziffern.", () =>
        actions.setDevicePinAction("123"),
      ),
    ],
    passkeyRegistrationOptionsAction: [
      rejects(
        "a current password that is not text",
        "Das aktuelle Passwort muss Text sein.",
        () => actions.passkeyRegistrationOptionsAction(42 as Bad),
      ),
    ],
    addPasskeyAction: [
      rejects(
        "a name that is not text",
        "Die Bezeichnung muss Text sein.",
        () => actions.addPasskeyAction(aFile() as Bad, {}),
      ),
      rejects("a name too long", tooLong("Die Bezeichnung", "100"), () =>
        actions.addPasskeyAction(text(101), {}),
      ),
      rejects("no answer of a device", PASSKEY_NOT_ADDED, () =>
        actions.addPasskeyAction("iPhone", null),
      ),
    ],
    deletePasskeyAction: [
      rejects("a non-UUID ID", INVALID_ID, () =>
        actions.deletePasskeyAction(NOT_A_UUID, FIXTURE_PASSWORD),
      ),
      rejects(
        "a current password that is not text",
        "Das aktuelle Passwort muss Text sein.",
        () =>
          actions.deletePasskeyAction(
            "00000000-0000-4000-8000-000000000000",
            42 as Bad,
          ),
      ),
      rejects("an unknown ID", "Passkey nicht gefunden.", () =>
        actions.deletePasskeyAction(
          "00000000-0000-4000-8000-000000000000",
          FIXTURE_PASSWORD,
        ),
      ),
    ],
  },
  { db: () => db, actAs },
);

/** Like {@link codeCalls}, for a form that also asks for the current password. */
function confirmedCodeCalls(
  action: (prev: object, formData: FormData) => Promise<unknown>,
): BadCall[] {
  return [
    ...codeCalls(action),
    rejects(
      "a current password as a file",
      "Das aktuelle Passwort muss Text sein.",
      () => action({}, form({ code: "123456", currentPassword: aFile() })),
    ),
  ];
}

/** Bad calls of an action that takes a form with a TOTP code. */
function codeCalls(
  action: (prev: object, formData: FormData) => Promise<unknown>,
): BadCall[] {
  return [
    rejects("no FormData", INVALID_FORM_DATA, () => action({}, null as Bad)),
    rejects("a code as a file", "Der Code muss Text sein.", () =>
      action({}, form({ code: aFile() })),
    ),
  ];
}

async function changePassword(
  ip: string,
  currentPassword: string,
  newPassword = NEW_PASSWORD,
) {
  state.forwardedFor = ip;
  const result = await changePasswordAction(
    {},
    form({ currentPassword, password: newPassword }),
  );
  return result.error ?? "changed";
}

/** A failed login from `ip`, counted against the limiter `loginAction` uses. */
async function failLogin(ip: string) {
  return (
    await attemptLogin(db, loginRateLimiter, ip, "anna", "wrong-password!")
  ).status;
}

async function passwordIs(password: string) {
  return (await authenticate(db, "anna", password)) !== null;
}

describe("changePasswordAction", () => {
  it("replaces the password and keeps this browser signed in", async () => {
    expect(await changePassword("198.51.100.14", PASSWORD)).toBe("changed");

    expect(await passwordIs(NEW_PASSWORD)).toBe(true);
    expect(await passwordIs(PASSWORD)).toBe(false);
    const token = state.cookieJar.get(SESSION_COOKIE)?.value ?? "";
    expect(await findUserBySessionToken(db, token)).toMatchObject({
      id: anna.id,
    });
    // Danach der Hinweis an die hinterlegte Adresse (Spezifikation 26).
    expect(state.later).toHaveLength(1);
  });

  it.each([false, true])(
    "keeps whether the session had a second factor (%s)",
    async (secondFactor) => {
      state.cookieJar.set(SESSION_COOKIE, {
        value: (await createSession(db, anna.id, Date.now(), secondFactor))
          .token,
      });
      expect(await changePassword("198.51.100.15", PASSWORD)).toBe("changed");

      const token = state.cookieJar.get(SESSION_COOKIE)?.value ?? "";
      expect(await sessionHasSecondFactor(db, token)).toBe(secondFactor);
    },
  );

  it.each(UNREADABLE_FORMS)("counts no attempt for $what", async ({ call }) => {
    state.forwardedFor = "198.51.100.30";
    const trackedBefore = loginRateLimiter.trackedKeyCount;

    await call(NO_FIXTURE);

    expect(loginRateLimiter.trackedKeyCount).toBe(trackedBefore);
  });
});

describe("changeEmailAction", () => {
  it("changes the own address with the current password", async () => {
    state.forwardedFor = "198.51.100.40";
    await db.query("UPDATE users SET email = 'alt@example.org' WHERE id = $1", [
      anna.id,
    ]);
    expect(
      await actions.changeEmailAction("neu@example.org", PASSWORD),
    ).toEqual({});
    const { rows } = await db.query("SELECT email FROM users WHERE id = $1", [
      anna.id,
    ]);
    expect(rows[0].email).toBe("neu@example.org");
    // Der Hinweis an die bisherige Adresse kommt nach der Antwort.
    expect(state.later).toHaveLength(1);
  });

  it("refuses a wrong password and tells nobody", async () => {
    state.forwardedFor = "198.51.100.41";
    expect(
      await actions.changeEmailAction("neu@example.org", "falsch"),
    ).toEqual({ error: "Das aktuelle Passwort ist nicht korrekt." });
    expect(state.later).toEqual([]);
  });
});

describe("changePasswordAction rate limit", () => {
  it("shares the counter with failed logins: the next login is refused", async () => {
    for (let i = 0; i < 3; i++) {
      expect(await failLogin("198.51.100.12")).toBe("invalid");
    }
    for (let i = 0; i < 2; i++) {
      await changePassword("198.51.100.12", "wrong-password!");
    }
    expect(await failLogin("198.51.100.12")).toBe("rate-limited");
  });

  it("shares the counter with failed logins: the next password change is refused", async () => {
    for (let i = 0; i < 3; i++) {
      await failLogin("198.51.100.13");
    }
    for (let i = 0; i < 2; i++) {
      await changePassword("198.51.100.13", "wrong-password!");
    }
    expect(await changePassword("198.51.100.13", PASSWORD)).toBe(RATE_LIMITED);
    expect(await passwordIs(PASSWORD)).toBe(true);
  });
});

describe("setDevicePinAction", () => {
  it("sets the own Tablet-PIN", async () => {
    const token = await signIn(db, "helfer");
    state.cookieJar.set(SESSION_COOKIE, { value: token });
    const me = await findUserBySessionToken(db, token);
    expect(await hasDevicePin(db, me?.id as string)).toBe(false);

    expect(await actions.setDevicePinAction("4711")).toEqual({});

    expect(await hasDevicePin(db, me?.id as string)).toBe(true);
  });
});

describe("logoutAction", () => {
  it("ends the session in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { token } = await createSession(db, anna.id);
    state.cookieJar.clear();
    state.cookieJar.set("__Host-einsatz_session", { value: token });

    await expect(logoutAction()).rejects.toMatchObject({
      redirectTo: "/login?abgemeldet",
    });

    expect(state.cookieJar.size).toBe(0);
    expect(await findUserBySessionToken(db, token)).toBeNull();
    // Browsers ignore a __Host- cookie, even a deleting one, without Secure.
    expect(state.deletedCookies).toEqual([
      {
        name: "__Host-einsatz_session",
        options: expect.objectContaining({ secure: true, path: "/" }),
      },
    ]);
  });
});

describe("logoutOtherSessionsAction", () => {
  it("ends every other session of the user, keeping this one and other users'", async () => {
    const own = state.cookieJar.get(SESSION_COOKIE)?.value as string;
    const phone = (await createSession(db, anna.id)).token;
    const tablet = (await createSession(db, anna.id)).token;
    const bob = await insertUser(db, {
      username: "bob",
      passwordHash: "h",
      role: "fuehrung",
    });
    const bobs = (await createSession(db, bob.id)).token;

    expect(await logoutOtherSessionsAction()).toEqual({});

    expect(await findUserBySessionToken(db, phone)).toBeNull();
    expect(await findUserBySessionToken(db, tablet)).toBeNull();
    expect(await findUserBySessionToken(db, own)).toMatchObject({
      id: anna.id,
    });
    expect(await findUserBySessionToken(db, bobs)).toMatchObject({
      id: bob.id,
    });
  });
});

/** The calls in {@link UNREADABLE_FORMS} use no object of the fixture. */
const NO_FIXTURE = {} as Fixture;

describe("the Zwei-Faktor-Anmeldung on the Konto page", () => {
  const nowCode = (secret: string) =>
    generateSync({ secret, epoch: Math.floor(Date.now() / 1000) });

  let setUps = 0;
  async function setUp() {
    // Eine eigene Adresse je Einrichtung: Das Passwort zählt gegen das
    // prozessweite Login-Limit.
    state.forwardedFor = `198.51.100.${200 + setUps++}`;
    const started = await actions.startTotpSetupAction(PASSWORD);
    if (!started.secret) throw new Error("no secret");
    state.forwardedFor = "198.51.100.70";
    const confirmed = await actions.confirmTotpSetupAction(
      {},
      form({ code: nowCode(started.secret) }),
    );
    return { secret: started.secret, confirmed };
  }

  it("sets TOTP up for oneself and hands out the recovery codes", async () => {
    const { confirmed } = await setUp();
    expect(confirmed.recoveryCodes).toHaveLength(10);
    expect(await hasTotp(db, anna.id)).toBe(true);
    expect(await actions.startTotpSetupAction(PASSWORD)).toEqual({
      error: "Die Zwei-Faktor-Anmeldung ist schon eingerichtet.",
    });
  });

  it("starts no setup without the current password, and records the failure", async () => {
    state.forwardedFor = "198.51.100.76";
    expect(await actions.startTotpSetupAction("not-my-password")).toEqual({
      error: "Das aktuelle Passwort ist nicht korrekt.",
    });
    expect((await listSystemLogEntries(db))[0]).toMatchObject({
      kind: "anmeldung-fehlgeschlagen",
      text: "Bestätigung des Passworts von „anna“ fehlgeschlagen",
    });
  });

  /** Ein Helfer hat keine Pflicht zum zweiten Faktor. */
  async function becomeHelfer(id: string) {
    const { rows } = await db.query<{ id: string }>(
      "INSERT INTO organizational_units (id, name, kind) VALUES (gen_random_uuid(), 'OV Test', 'ortsverein') RETURNING id",
    );
    await db.query(
      `UPDATE users SET role = 'helfer', first_name = 'Anna', last_name = 'Test',
         organizational_unit_id = $2 WHERE id = $1`,
      [id, rows[0].id],
    );
  }

  it("asks for the current password before new recovery codes or switching off", async () => {
    const { secret } = await setUp();
    await becomeHelfer(anna.id);
    state.forwardedFor = "198.51.100.77";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 30_000);
    const code = nowCode(secret);
    expect(
      await actions.regenerateRecoveryCodesAction(
        {},
        form({ code, currentPassword: "not-my-password" }),
      ),
    ).toEqual({ error: "Das aktuelle Passwort ist nicht korrekt." });
    expect(
      await actions.disableTotpAction(
        {},
        form({ code, currentPassword: "not-my-password" }),
      ),
    ).toEqual({ error: "Das aktuelle Passwort ist nicht korrekt." });
    vi.useRealTimers();
    expect(await hasTotp(db, anna.id)).toBe(true);
  });

  it("replaces the recovery codes only with a valid code", async () => {
    const { secret } = await setUp();
    state.forwardedFor = "198.51.100.71";
    expect(
      await actions.regenerateRecoveryCodesAction(
        {},
        form({ code: "000000", currentPassword: PASSWORD }),
      ),
    ).toEqual({ error: "Der Code stimmt nicht." });
    // Der Code der Einrichtung gilt nicht noch einmal; erst der nächste.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 30_000);
    const result = await actions.regenerateRecoveryCodesAction(
      {},
      form({ code: nowCode(secret), currentPassword: PASSWORD }),
    );
    vi.useRealTimers();
    expect(result.recoveryCodes).toHaveLength(10);
  });

  it("does not let Führung switch TOTP off, but lets a Helfer do it and ends its other sessions", async () => {
    const { secret } = await setUp();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 30_000);
    expect(
      await actions.disableTotpAction(
        {},
        form({ code: nowCode(secret), currentPassword: PASSWORD }),
      ),
    ).toEqual({
      error:
        "Für dieses Konto ist die Zwei-Faktor-Anmeldung Pflicht; abschalten kann sie nur ein Admin per Zurücksetzen.",
    });

    await becomeHelfer(anna.id);
    const other = await createSession(db, anna.id);
    vi.setSystemTime(Date.now() + 30_000);
    expect(
      await actions.disableTotpAction(
        {},
        form({ code: nowCode(secret), currentPassword: PASSWORD }),
      ),
    ).toEqual({ disabled: true });
    vi.useRealTimers();
    expect(await hasTotp(db, anna.id)).toBe(false);
    expect(await findUserBySessionToken(db, other.token)).toBeNull();
  });
});

describe("adding and deleting a passkey", () => {
  async function addPasskey(password: string) {
    const started = await actions.passkeyRegistrationOptionsAction(password);
    if (!started.options) return started;
    const device = new SoftAuthenticator();
    return actions.addPasskeyAction("iPhone", device.register(started.options));
  }

  it("adds a passkey after the current password", async () => {
    state.forwardedFor = "198.51.100.71";
    expect(await addPasskey(PASSWORD)).toEqual({});
    expect(await listPasskeys(db, anna.id)).toMatchObject([{ name: "iPhone" }]);
  });

  it("asks the device nothing without the current password", async () => {
    state.forwardedFor = "198.51.100.72";
    expect(await addPasskey("not-my-password")).toEqual({
      error: "Das aktuelle Passwort ist nicht korrekt.",
    });
    expect(await listPasskeys(db, anna.id)).toEqual([]);
  });

  it("counts wrong passwords against the login limit", async () => {
    state.forwardedFor = "198.51.100.73";
    for (let i = 0; i < 5; i++) await addPasskey("not-my-password");
    expect(await addPasskey(PASSWORD)).toEqual({ error: RATE_LIMITED });
  });

  it("deletes the account's own passkey and ends the other sessions, as after losing a device", async () => {
    state.forwardedFor = "198.51.100.74";
    await addPasskey(PASSWORD);
    const [passkey] = await listPasskeys(db, anna.id);
    const lostPhone = await createSession(db, anna.id);

    expect(await actions.deletePasskeyAction(passkey.id, PASSWORD)).toEqual({});

    expect(await listPasskeys(db, anna.id)).toEqual([]);
    expect(await findUserBySessionToken(db, lostPhone.token)).toBeNull();
    expect(
      await actions.passkeyRegistrationOptionsAction(PASSWORD),
    ).toHaveProperty("options");
  });

  it("keeps the passkey without the current password", async () => {
    state.forwardedFor = "198.51.100.75";
    await addPasskey(PASSWORD);
    const [passkey] = await listPasskeys(db, anna.id);
    expect(
      await actions.deletePasskeyAction(passkey.id, "not-my-password"),
    ).toEqual({ error: "Das aktuelle Passwort ist nicht korrekt." });
    expect(await listPasskeys(db, anna.id)).toHaveLength(1);
  });
});
