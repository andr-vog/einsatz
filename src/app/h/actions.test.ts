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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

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
import * as actions from "./actions";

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
