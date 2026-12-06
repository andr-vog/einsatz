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

import { GeneralMapView, type GeneralMapViewProps } from "@/map/GeneralMapView";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import { geocodeAddressAction, nearestAddressAction } from "./actions";
import Home from "./page";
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

expectPageRequiresLogin(Home, { actAs });

async function start() {
  const page = (await Home()) as {
    type: unknown;
    props: GeneralMapViewProps;
  };
  expect(page.type).toBe(GeneralMapView);
  return page.props;
}

describe("start page", () => {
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

  it("offers Mitarbeit only the Einsätze it is assigned to", async () => {
    const mine = await insertFrameOperation(db, {
      name: "Brand",
      description: null,
      kind: "single",
    });
    await insertFrameOperation(db, { name: "Marathon", description: null });
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, mine.id, me!.id, "chef");

    const props = await start();

    expect(props.running.map((o) => o.name)).toEqual(["Brand"]);
    expect(props.hasAdminNotices).toBe(false);
    expect(props.newIncident).toBeNull();
  });

  it("marks waiting admin notices for an admin without a passkey", async () => {
    await actAs("admin");

    expect((await start()).hasAdminNotices).toBe(true);
  });
});
