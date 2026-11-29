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

import { readAppSettings } from "@/server/settings/app-settings";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const { setTwoFactorForAllAction } = actions;

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: ["setTwoFactorForAllAction"],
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
