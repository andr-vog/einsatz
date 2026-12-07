import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  photonQueries: [] as string[],
  photonNear: [] as unknown[],
  reverseCalls: [] as unknown[],
  w3wCalls: [] as unknown[],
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
      return [{ label: "Steinheim", lat: 48.96, lng: 9.28 }];
    },
    reverse: async (position: unknown) => {
      state.reverseCalls.push(position);
      return { label: "Marktplatz, Steinheim", lat: 48.965, lng: 9.279 };
    },
  },
}));
vi.mock("@/server/what3words/what3words", async (original) => {
  const square = {
    words: "gefüllt.kleiner.nachmittag",
    nearestPlace: "Steinheim",
    lat: 48.965,
    lng: 9.279,
  };
  return {
    ...(await original<object>()),
    createWhat3WordsApi: () => ({
      wordsAt: async (position: unknown) => {
        state.w3wCalls.push(position);
        return square;
      },
      positionOf: async (words: string) => {
        state.w3wCalls.push(words);
        return square;
      },
    }),
  };
});

import { geocodeGate } from "@/server/geocoder/geocode-service";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import { what3wordsGate } from "@/server/what3words/what3words-service";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, noHits, rejects, text } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const {
  geocodeAddressAction,
  nearestAddressAction,
  what3wordsAtAction,
  what3wordsPositionAction,
} = actions;

const STEINHEIM = { lat: 48.965, lng: 9.279 };
const SQUARE = {
  words: "gefüllt.kleiner.nachmittag",
  nearestPlace: "Steinheim",
  ...STEINHEIM,
};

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
  state.reverseCalls = [];
  state.w3wCalls = [];
  geocodeGate.reset();
  what3wordsGate.reset();
  vi.stubEnv("W3W_API_KEY", "TESTKEY9");
});
afterEach(() => vi.unstubAllEnvs());

expectEveryActionRequiresLogin(actions, { actAs });

// Photon fände immer einen Treffer: keine Treffer heißt, Photon wurde nicht gefragt.
expectBadCallsRejected(
  actions,
  {
    geocodeAddressAction: [
      noHits("a query as a number", () => geocodeAddressAction(12345 as Bad)),
      noHits("a query of null", () => geocodeAddressAction(null as Bad)),
      noHits("a query as an object", () => geocodeAddressAction({} as Bad)),
      noHits("a query of 201", () => geocodeAddressAction(`St${text(199)}`)),
    ],
    what3wordsAtAction: [
      rejects("a latitude beyond 90°", "Ungültige Koordinaten.", () =>
        what3wordsAtAction({ lat: 91, lng: 0 }),
      ),
      rejects("coordinates as text", "Ungültige Koordinaten.", () =>
        what3wordsAtAction("48.9, 9.2" as Bad),
      ),
      rejects("no point", "Ungültige Koordinaten.", () =>
        what3wordsAtAction(null as Bad),
      ),
    ],
    what3wordsPositionAction: [
      rejects("two words", "Keine What3Words-Adresse.", () =>
        what3wordsPositionAction("gefüllt.kleiner"),
      ),
      rejects("a number", "Keine What3Words-Adresse.", () =>
        what3wordsPositionAction(12 as Bad),
      ),
      rejects("too long words", "Keine What3Words-Adresse.", () =>
        what3wordsPositionAction(`${"a".repeat(80)}.b.c`),
      ),
    ],
    nearestAddressAction: [
      rejects("a longitude beyond 180°", "Ungültige Koordinaten.", () =>
        nearestAddressAction({ lat: 0, lng: 181 }),
      ),
      rejects("no point", "Ungültige Koordinaten.", () =>
        nearestAddressAction(undefined as Bad),
      ),
    ],
  },
  { db, actAs },
);

describe("geocodeAddressAction", () => {
  it("finds the address Photon finds, also for a Führungsassistenz", async () => {
    await actAs("fuehrungsassistenz");

    expect(await geocodeAddressAction("Steinheim")).toEqual([
      { label: "Steinheim", lat: 48.96, lng: 9.28 },
    ]);
    expect(state.photonNear).toEqual([undefined]);
  });

  it("prefers hits near the Standardausschnitt der Organisation", async () => {
    await setOrganizationDefaultView(
      db(),
      { lat: 49, lng: 9.3, zoom: 13 },
      "admin",
    );
    await actAs("fuehrung");

    await geocodeAddressAction("Steinheim");

    expect(state.photonNear).toEqual([{ lat: 49, lng: 9.3 }]);
  });
});

describe("what3wordsAtAction", () => {
  it("gives the three words of a point, also for a Führungsassistenz", async () => {
    await actAs("fuehrungsassistenz");

    expect(await what3wordsAtAction(STEINHEIM)).toEqual(SQUARE);
    expect(state.w3wCalls).toEqual([STEINHEIM]);
  });
});

describe("what3wordsPositionAction", () => {
  it("gives the point of three words", async () => {
    await actAs("fuehrungsassistenz");

    expect(
      await what3wordsPositionAction("gefüllt.kleiner.nachmittag"),
    ).toEqual(SQUARE);
  });
});

describe("nearestAddressAction", () => {
  it("gives the nearest address of a point", async () => {
    await actAs("fuehrungsassistenz");

    expect(await nearestAddressAction(STEINHEIM)).toEqual({
      label: "Marktplatz, Steinheim",
      lat: 48.965,
      lng: 9.279,
    });
    expect(state.reverseCalls).toHaveLength(1);
  });
});
