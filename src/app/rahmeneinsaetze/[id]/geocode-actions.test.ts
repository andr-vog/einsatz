import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  photonQueries: [] as string[],
  photonNear: [] as unknown[],
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("@/server/geocoder/photon", () => ({
  photonGeocoder: {
    geocode: async (query: string, near?: unknown) => {
      state.photonQueries.push(query);
      state.photonNear.push(near);
      return [{ label: "Hamburg", lat: 53.55, lng: 9.99 }];
    },
  },
}));

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { geocodeGate } from "@/server/geocoder/geocode-service";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { type Bad, noHits, text } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./geocode-actions";

const { geocodeAddressAction } = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
  state.photonQueries = [];
  state.photonNear = [];
  geocodeGate.reset();
});

expectEveryActionRequiresLogin(actions, { actAs });

// Photon fände immer einen Treffer: keine Treffer heißt, Photon wurde nicht gefragt.
expectBadCallsRejected(
  actions,
  {
    geocodeAddressAction: [
      noHits("a query as a number", (f) =>
        geocodeAddressAction(f.frameOperationId, 12345 as Bad),
      ),
      noHits("a query of null", (f) =>
        geocodeAddressAction(f.frameOperationId, null as Bad),
      ),
      noHits("a query as an object", (f) =>
        geocodeAddressAction(f.frameOperationId, {} as Bad),
      ),
      noHits("a query of 201", (f) =>
        geocodeAddressAction(f.frameOperationId, `Ha${text(199)}`),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  { geocodeAddressAction: "takes only the Rahmeneinsatz-ID" },
  { db, actAs },
);

describe("geocodeAddressAction", () => {
  it("asks Photon nothing for a closed Rahmeneinsatz", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    await db().query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [op.id],
    );
    expect(await geocodeAddressAction(op.id, "Hamburg")).toEqual([]);
    expect(state.photonQueries).toEqual([]);
  });

  it("finds the address Photon finds", async () => {
    await actAs("fuehrung");

    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    expect(await geocodeAddressAction(op.id, "Hamburg")).toEqual([
      { label: "Hamburg", lat: 53.55, lng: 9.99 },
    ]);
  });

  it("prefers hits near the map centre it is given", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });

    await geocodeAddressAction(op.id, "Hauptstraße 23", { lat: 53.5, lng: 10 });

    expect(state.photonNear).toEqual([{ lat: 53.5, lng: 10 }]);
  });

  it("prefers hits near the organisation's Standardausschnitt without a map centre", async () => {
    await actAs("fuehrung");
    await setOrganizationDefaultView(
      db(),
      { lat: 48.984, lng: 9.288, zoom: 12 },
      "chef",
    );
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });

    await geocodeAddressAction(op.id, "Hauptstraße 23");

    expect(state.photonNear).toEqual([{ lat: 48.984, lng: 9.288 }]);
  });

  it("asks without a point when neither a map centre nor a Standardausschnitt is known", async () => {
    await actAs("fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });

    await geocodeAddressAction(op.id, "Hauptstraße 23");

    expect(state.photonNear).toEqual([undefined]);
  });
});
