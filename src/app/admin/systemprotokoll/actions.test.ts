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

import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const { loadSystemLogAction } = actions;

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: ["loadSystemLogAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    loadSystemLogAction: [
      rejects("an unknown kind", "Unbekannte Art.", () =>
        loadSystemLogAction("alles" as Bad, null),
      ),
      rejects("a non-UUID entry", INVALID_ID, () =>
        loadSystemLogAction("alle", NOT_A_UUID),
      ),
      rejects("an entry as a number", INVALID_ID, () =>
        loadSystemLogAction("alle", 7 as Bad),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("loadSystemLogAction", () => {
  it("loads the newest entries of a kind, then older ones", async () => {
    await actAs("admin");
    for (const text of ["a", "b"]) {
      await appendSystemLogEntry(db, {
        kind: "nutzer-angelegt",
        actor: "chef",
        text,
      });
    }
    await appendSystemLogEntry(db, {
      kind: "fahrzeug-angelegt",
      actor: "chef",
      text: "Fahrzeug",
    });

    const { page } = await loadSystemLogAction("nutzerkonten", null);
    expect(page?.entries.map((e) => e.text)).toEqual(
      expect.arrayContaining(["a", "b"]),
    );
    expect(page?.entries.map((e) => e.text)).not.toContain("Fahrzeug");
    const older = await loadSystemLogAction(
      "nutzerkonten",
      page!.entries[0].id,
    );
    expect(older.page?.entries.map((e) => e.text)).toEqual([
      page!.entries[1].text,
    ]);
  });
});
