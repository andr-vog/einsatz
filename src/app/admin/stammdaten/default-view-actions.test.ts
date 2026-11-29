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
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./default-view-actions";

const { setOrganizationDefaultViewAction } = actions;

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: ["setOrganizationDefaultViewAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    setOrganizationDefaultViewAction: [
      rejects("a view of null", "Der Kartenausschnitt ist ungültig.", () =>
        setOrganizationDefaultViewAction(null as Bad),
      ),
      rejects("a latitude as text", "Ungültige Koordinaten.", () =>
        setOrganizationDefaultViewAction({
          lat: "49" as Bad,
          lng: 9,
          zoom: 12,
        }),
      ),
      rejects("a zoom of 20", "Ungültige Zoomstufe.", () =>
        setOrganizationDefaultViewAction({ lat: 49, lng: 9, zoom: 20 }),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("setOrganizationDefaultViewAction", () => {
  it("sets the organisation's Standardausschnitt, recording who did it", async () => {
    await actAs("admin");
    expect(
      await setOrganizationDefaultViewAction({ lat: 49, lng: 9.3, zoom: 13 }),
    ).toEqual({});
    expect((await readAppSettings(db)).defaultView).toEqual({
      lat: 49,
      lng: 9.3,
      zoom: 13,
    });
    const [entry] = await listSystemLogEntries(db);
    expect(entry).toMatchObject({
      kind: "einstellung-geändert",
      text: "Einstellung „Standardausschnitt“ auf 49.00000, 9.30000, Zoom 13 gesetzt",
    });
    expect(entry.actor).toBeTruthy();
  });
});
