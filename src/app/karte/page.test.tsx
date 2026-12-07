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

import { MapWindowWaiting } from "@/map/MapWindowWaiting";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import KarteWartetPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(KarteWartetPage, { actAs });

describe("Kartenfenster without Rahmeneinsatz", () => {
  it("shows the Lagekarte and follows the main window, also for a Führungsassistenz", async () => {
    await actAs("fuehrungsassistenz");
    const page = (await KarteWartetPage()) as {
      type: unknown;
      props: { map: { tileUrl: string; newIncident: unknown } };
    };
    expect(page.type).toBe(MapWindowWaiting);
    expect(page.props.map.tileUrl).toBe("/kacheln/{source}/{z}/{x}/{y}.png");
    expect(page.props.map.newIncident).toBeNull();
  });
});
