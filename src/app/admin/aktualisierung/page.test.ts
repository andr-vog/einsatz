import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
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

import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresAdmin } from "@/test/page-checks";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import UpdatePage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  vi.stubEnv("UPDATE_DIR", "");
  return () => vi.unstubAllEnvs();
});

expectPageRequiresAdmin(UpdatePage, { actAs });

describe("UpdatePage", () => {
  const panel = async () => {
    const page = (await UpdatePage()) as {
      props: { children: { props: { children: unknown[] } } };
    };
    const found = page.props.children.props.children.find(
      (child) =>
        (child as { props?: { initialState?: unknown } })?.props
          ?.initialState !== undefined,
    ) as {
      props: { initialState: { installed: boolean }; mayUpdate: boolean };
    };
    return found.props;
  };

  it("lets a session with a second factor update", async () => {
    state.token = await signInWithSecondFactor(db, "admin");
    const props = await panel();
    expect(props.mayUpdate).toBe(true);
    expect(props.initialState.installed).toBe(false);
  });

  it("lets no session without a second factor update", async () => {
    await actAs("admin");
    expect((await panel()).mayUpdate).toBe(false);
  });
});
