import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { forgetServiceKeys } from "@/server/settings/service-keys";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string }>(),
  later: [] as (() => Promise<unknown>)[],
  ip: "198.51.100.17",
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": state.ip }),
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
vi.mock("next/server", () => ({
  after: (fn: () => Promise<unknown>) => {
    state.later.push(fn);
  },
}));

import {
  RESET_INPUT_MISSING,
  RESET_UNAVAILABLE,
} from "@/server/auth/password-reset";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects, text } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.cookieJar.clear();
  if (caller === "anonymous") return;
  state.cookieJar.set("einsatz_session", { value: await signIn(db, caller) });
};

function configureSmtp() {
  vi.stubEnv("SMTP_HOST", "mail.example.org");
  vi.stubEnv("SMTP_FROM", "lage@example.org");
}

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.cookieJar.clear();
  state.later = [];
  configureSmtp();
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

expectEveryActionRequiresLogin(actions, {
  public: ["requestPasswordResetAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    requestPasswordResetAction: [
      rejects("nothing typed", RESET_INPUT_MISSING, () =>
        actions.requestPasswordResetAction("   "),
      ),
      rejects("a number", RESET_INPUT_MISSING, () =>
        actions.requestPasswordResetAction(42 as Bad),
      ),
      rejects("overlong input", RESET_INPUT_MISSING, () =>
        actions.requestPasswordResetAction(text(255)),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("requesting a reset link", () => {
  it("answers at once and looks the account up afterwards", async () => {
    state.ip = "198.51.100.18";
    expect(await actions.requestPasswordResetAction("niemand")).toEqual({});
    expect(state.later).toHaveLength(1);
    await state.later[0]();
  });

  it("gives the same answer over the limit, without looking anything up", async () => {
    state.ip = "198.51.100.19";
    for (let i = 0; i < 6; i++) {
      expect(await actions.requestPasswordResetAction("anna")).toEqual({});
    }
    expect(state.later).toHaveLength(5);
  });

  it("refuses without mail set up", async () => {
    vi.unstubAllEnvs();
    forgetServiceKeys();
    expect(await actions.requestPasswordResetAction("anna")).toEqual({
      error: RESET_UNAVAILABLE,
    });
  });
});
