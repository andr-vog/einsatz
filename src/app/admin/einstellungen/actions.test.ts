import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
// Ein Neustart der Traccar-Anbindung ginge ins Netz; die Tests sehen nur, dass er kommt.
const traccar = vi.hoisted(() => ({
  startTraccar: vi.fn(),
  stopTraccar: vi.fn(),
}));
vi.mock("@/server/traccar/traccar", () => traccar);
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { readAppSettings } from "@/server/settings/app-settings";
import { forgetServiceKeys, serviceKey } from "@/server/settings/service-keys";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import * as actions from "./actions";

const { setTwoFactorForAllAction, setServiceKeyAction, clearServiceKeyAction } =
  actions;

let db: Db;

// Admins melden sich hier mit zweitem Faktor an, wie es für sie Pflicht ist.
const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : caller === "admin"
        ? await signInWithSecondFactor(db, caller)
        : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  for (const name of [
    "W3W_API_KEY",
    "TRACCAR_URL",
    "TRACCAR_TOKEN",
    "TRACCAR_USER",
    "TRACCAR_PASSWORD",
  ]) {
    vi.stubEnv(name, "");
  }
  traccar.startTraccar.mockClear();
  traccar.stopTraccar.mockClear();
  return () => {
    vi.unstubAllEnvs();
    forgetServiceKeys();
  };
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: [
    "setTwoFactorForAllAction",
    "setServiceKeyAction",
    "clearServiceKeyAction",
  ],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    setTwoFactorForAllAction: [
      rejects(
        'a value of "ja"',
        "„Zwei-Faktor-Anmeldung für alle Rollen“ muss ja oder nein sein.",
        () => setTwoFactorForAllAction("ja" as Bad),
      ),
    ],
    setServiceKeyAction: [
      rejects("an unknown key", "Unbekannter Schlüssel.", () =>
        setServiceKeyAction("DATABASE_URL" as Bad, "x"),
      ),
      rejects(
        "an empty value",
        "„What3Words-API-Schlüssel“ darf nicht leer sein.",
        () => setServiceKeyAction("W3W_API_KEY", ""),
      ),
      rejects(
        "a value that is no text",
        "„What3Words-API-Schlüssel“ darf nicht leer sein.",
        () => setServiceKeyAction("W3W_API_KEY", { a: 1 } as Bad),
      ),
      rejects(
        "a URL with a query",
        "TRACCAR_URL ist nur die Basis-URL; Zugangsdaten gehören in TRACCAR_TOKEN bzw. TRACCAR_USER und TRACCAR_PASSWORD.",
        () => setServiceKeyAction("TRACCAR_URL", "https://t.example/?token=x"),
      ),
    ],
    clearServiceKeyAction: [
      rejects("an unknown key", "Unbekannter Schlüssel.", () =>
        clearServiceKeyAction("PROXY_SECRET" as Bad),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("setTwoFactorForAllAction", () => {
  it("switches „2FA für alle“ on and off", async () => {
    await actAs("admin");
    expect(await setTwoFactorForAllAction(true)).toEqual({});
    expect(await readAppSettings(db)).toMatchObject({
      twoFactorForAll: true,
    });
    expect(await setTwoFactorForAllAction(false)).toEqual({});
    expect(await readAppSettings(db)).toMatchObject({
      twoFactorForAll: false,
    });
  });
});

describe("setServiceKeyAction", () => {
  it("stores a key that takes effect at once", async () => {
    await actAs("admin");
    expect(await setServiceKeyAction("W3W_API_KEY", "GEHEIM12")).toEqual({});
    expect(serviceKey("W3W_API_KEY")).toBe("GEHEIM12");
    expect(traccar.stopTraccar).not.toHaveBeenCalled();
  });

  it("restarts Traccar when one of its keys changes", async () => {
    await actAs("admin");
    expect(await setServiceKeyAction("TRACCAR_TOKEN", "t0k")).toEqual({});
    expect(traccar.stopTraccar).toHaveBeenCalledTimes(1);
    expect(traccar.startTraccar).toHaveBeenCalledTimes(1);
    expect(await clearServiceKeyAction("TRACCAR_TOKEN")).toEqual({});
    expect(serviceKey("TRACCAR_TOKEN")).toBeNull();
    expect(traccar.startTraccar).toHaveBeenCalledTimes(2);
  });

  it("refuses an admin session without a second factor", async () => {
    state.token = await signIn(db, "admin");
    expect(await setServiceKeyAction("W3W_API_KEY", "GEHEIM12")).toEqual({
      error:
        "Schlüssel ändern nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.",
    });
    expect(await clearServiceKeyAction("W3W_API_KEY")).toEqual({
      error:
        "Schlüssel ändern nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.",
    });
    expect(serviceKey("W3W_API_KEY")).toBeNull();
    expect(await listSystemLogEntries(db)).toEqual([]);
  });
});
