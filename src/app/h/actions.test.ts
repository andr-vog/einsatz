import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  set: [] as string[],
  ip: "10.9.0.1",
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": state.ip }),
  cookies: async () => ({
    get: (name: string) =>
      name.includes("session") && state.token
        ? { value: state.token }
        : undefined,
    set: (name: string, value: string) => {
      if (name.includes("session")) {
        state.token = value;
        state.set.push(name);
      }
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { generateSync } from "otplib";
import { WRONG_SECOND_FACTOR } from "@/app/login/login-messages";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  attendanceOf,
  createRegistrationCode,
  REGISTRATION_CODE_INVALID,
} from "@/server/helfer/registration";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresHelfer,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import { enableTotp } from "@/test/totp";
import * as actions from "./actions";

const PASSKEY_FAILED =
  "Der Passkey hat nicht geklappt. Bitte noch einmal versuchen.";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresHelfer(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    stepUpOptionsAction: "takes no input",
    stepUpPasskeyAction: [
      rejects("no answer of a device", PASSKEY_FAILED, () =>
        actions.stepUpPasskeyAction(undefined as Bad),
      ),
    ],
    stepUpTotpAction: [
      rejects("a code as a number", WRONG_SECOND_FACTOR, () =>
        actions.stepUpTotpAction(123456 as Bad),
      ),
    ],
    markPresentAction: [
      rejects("a made-up code", REGISTRATION_CODE_INVALID, () =>
        actions.markPresentAction("no-such-code"),
      ),
      rejects("a code as a number", REGISTRATION_CODE_INVALID, () =>
        actions.markPresentAction(42 as Bad),
      ),
    ],
  },
  { db: () => db, actAs: () => actAs("helfer") },
);

describe("markPresentAction", () => {
  it("notes the signed-in Helfer as present", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { code } = await createRegistrationCode(db, op.id, "chef");
    await actAs("helfer");

    expect(await actions.markPresentAction(code)).toEqual({
      frameOperation: "Stadtlauf",
    });
    expect((await attendanceOf(db, op.id)).present).toMatchObject([
      { displayName: "Hanna Helfer" },
    ]);
  });
});

describe("stepUpTotpAction", () => {
  async function aHelferWithTotp() {
    await actAs("helfer");
    const { rows } = await db.query<{ id: string }>(
      "SELECT u.id FROM users u JOIN sessions s ON s.user_id = u.id ORDER BY s.last_seen_at DESC LIMIT 1",
    );
    const { secret } = await enableTotp(db, rows[0].id);
    return secret;
  }

  it("replaces the session with one with a second factor for the right code", async () => {
    state.ip = "10.9.0.2";
    const secret = await aHelferWithTotp();
    const before = state.token as string;
    expect(await sessionHasSecondFactor(db, before)).toBe(false);

    expect(await actions.stepUpTotpAction(generateSync({ secret }))).toEqual(
      {},
    );

    expect(state.token).not.toBe(before);
    expect(await sessionHasSecondFactor(db, state.token as string)).toBe(true);
    expect(await sessionHasSecondFactor(db, before)).toBe(false);
  });

  it("keeps the session for a wrong code", async () => {
    state.ip = "10.9.0.3";
    await aHelferWithTotp();
    const before = state.token;

    expect(await actions.stepUpTotpAction("000000")).toEqual({
      error: WRONG_SECOND_FACTOR,
    });
    expect(state.token).toBe(before);
  });
});
