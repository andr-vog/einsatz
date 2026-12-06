import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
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

import {
  forgetServiceKeys,
  setServiceKey,
} from "@/server/settings/service-keys";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresAdmin } from "@/test/page-checks";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import SettingsPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresAdmin(SettingsPage, { actAs });

describe("SettingsPage", () => {
  // Die Props des Schlüssel-Panels, so wie sie zum Browser gehen.
  const keysPanel = async () => {
    const page = (await SettingsPage()) as {
      props: { children: { props: { children: unknown[] } } };
    };
    const panel = page.props.children.props.children.find(
      (child) =>
        (child as { props?: { keys?: unknown } })?.props?.keys !== undefined,
    ) as { props: { keys: unknown; mayEdit: boolean } };
    return panel.props;
  };

  it("sends the keys' state to the browser, never a secret", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    onTestFinished(() => {
      vi.unstubAllEnvs();
      forgetServiceKeys();
    });
    await setServiceKey(db, "W3W_API_KEY", "GEHEIM12", "chef");
    state.token = await signInWithSecondFactor(db, "admin");
    const props = await keysPanel();
    expect(props.mayEdit).toBe(true);
    expect(JSON.stringify(props.keys)).toContain("W3W_API_KEY");
    expect(JSON.stringify(props.keys)).not.toContain("GEHEIM12");
  });

  it("offers no changes to a session without a second factor", async () => {
    await actAs("admin");
    expect((await keysPanel()).mayEdit).toBe(false);
  });
});
