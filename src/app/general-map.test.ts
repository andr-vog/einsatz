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

import { findUserBySessionToken } from "@/server/auth/sessions";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { assignAsAssistant, signIn } from "@/test/sign-in";
import { geocodeAddressAction, nearestAddressAction } from "./actions";
import { loadGeneralMap } from "./general-map";
import {
  createSingleIncidentAction,
  locateSiteAction,
} from "./rahmeneinsaetze/actions";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

async function start() {
  const user = await findUserBySessionToken(db, state.token as string);
  return loadGeneralMap(db, user!);
}

describe("loadGeneralMap", () => {
  it("is the Lagekarte with the account's tiles and search, also without an Einsatz", async () => {
    await actAs("fuehrung");

    const props = await start();

    expect(props.running).toEqual([]);
    expect(props.tileUrl).toBe("/kacheln/{source}/{z}/{x}/{y}.png");
    expect(props.organizationDefaultView).toBeNull();
    expect(props.onGeocode).toBe(geocodeAddressAction);
    expect(props.locationServices.nearestAddress).toBe(nearestAddressAction);
    expect(props.newIncident).toEqual({
      onCreate: createSingleIncidentAction,
      onLocate: locateSiteAction,
    });
  });

  it("opens at the Standardausschnitt der Organisation", async () => {
    const view = { lat: 49, lng: 9.3, zoom: 13 };
    await setOrganizationDefaultView(db, view, "admin");
    await actAs("fuehrung");

    expect((await start()).organizationDefaultView).toEqual(view);
  });

  it("offers a Führungsassistenz only the Einsätze of its Einteilung", async () => {
    const mine = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    await insertFrameOperation(db, { name: "Marathon", description: null });
    await actAs("fuehrungsassistenz");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignAsAssistant(db, mine.id, me!.id);

    const props = await start();

    expect(props.running.map((o) => o.name)).toEqual([
      expect.stringMatching(/^Anderswo /),
      "Brand",
    ]);
    expect(props.hasAdminNotices).toBe(false);
    expect(props.newIncident).toBeNull();
  });

  it("marks waiting admin notices for an admin without a passkey", async () => {
    await actAs("admin");

    expect((await start()).hasAdminNotices).toBe(true);
  });
});
