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
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { aLeadAccount } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import { geocodeAddressAction } from "./actions";
import Home from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(Home, { actAs });

describe("start page", () => {
  it("is the Lagekarte, also for Mitarbeit", async () => {
    await actAs("mitarbeit");

    const page = (await Home()) as {
      type: unknown;
      props: GeneralMapViewProps;
    };

    expect(page.type).toBe(GeneralMapView);
    expect(page.props.onGeocode).toBe(geocodeAddressAction);
    expect(page.props.mapWindow).toBeUndefined();
  });

  it("sends a Helfer in the Führung to Mein Dienst, where its day starts", async () => {
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    state.token = (await aLeadAccount(db, op.id)).token;
    await expect(Home()).rejects.toMatchObject({ redirectTo: "/h" });
  });
});
