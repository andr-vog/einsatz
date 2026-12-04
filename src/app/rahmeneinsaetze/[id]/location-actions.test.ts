import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  w3wKeys: [] as string[],
  w3wCalls: [] as unknown[],
  reverseCalls: [] as unknown[],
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
vi.mock("@/server/what3words/what3words", async (original) => {
  const square = {
    words: "gefüllt.kleiner.nachmittag",
    nearestPlace: "Hamburg",
    lat: 53.55108,
    lng: 9.993684,
  };
  return {
    ...(await original<object>()),
    createWhat3WordsApi: (key: string) => {
      state.w3wKeys.push(key);
      return {
        wordsAt: async (position: unknown) => {
          state.w3wCalls.push(position);
          return square;
        },
        positionOf: async (words: string) => {
          state.w3wCalls.push(words);
          return square;
        },
      };
    },
  };
});
vi.mock("@/server/geocoder/photon", () => ({
  photonGeocoder: {
    geocode: async () => [],
    reverse: async (position: unknown) => {
      state.reverseCalls.push(position);
      return { label: "Plan, 20095 Hamburg", lat: 53.5511, lng: 9.9937 };
    },
  },
}));

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { geocodeGate } from "@/server/geocoder/geocode-service";
import { what3wordsGate } from "@/server/what3words/what3words-service";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./location-actions";

const { nearestAddressAction, what3wordsAtAction, what3wordsPositionAction } =
  actions;

const KEY = "TESTKEY9";
const HAMBURG = { lat: 53.55108, lng: 9.99368 };

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
  state.w3wKeys = [];
  state.w3wCalls = [];
  state.reverseCalls = [];
  geocodeGate.reset();
  what3wordsGate.reset();
  vi.stubEnv("W3W_API_KEY", KEY);
});
afterEach(() => vi.unstubAllEnvs());

expectEveryActionRequiresLogin(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    what3wordsAtAction: [
      rejects("a latitude beyond 90°", "Ungültige Koordinaten.", (f) =>
        what3wordsAtAction(f.frameOperationId, { lat: 91, lng: 0 }),
      ),
      rejects("coordinates as text", "Ungültige Koordinaten.", (f) =>
        what3wordsAtAction(f.frameOperationId, "53.5, 9.9" as Bad),
      ),
      rejects("no point", "Ungültige Koordinaten.", (f) =>
        what3wordsAtAction(f.frameOperationId, null as Bad),
      ),
    ],
    what3wordsPositionAction: [
      rejects("two words", "Keine What3Words-Adresse.", (f) =>
        what3wordsPositionAction(f.frameOperationId, "gefüllt.kleiner"),
      ),
      rejects("a number", "Keine What3Words-Adresse.", (f) =>
        what3wordsPositionAction(f.frameOperationId, 12 as Bad),
      ),
      rejects("too long words", "Keine What3Words-Adresse.", (f) =>
        what3wordsPositionAction(f.frameOperationId, `${"a".repeat(80)}.b.c`),
      ),
    ],
    nearestAddressAction: [
      rejects("a longitude beyond 180°", "Ungültige Koordinaten.", (f) =>
        nearestAddressAction(f.frameOperationId, { lat: 0, lng: 181 }),
      ),
      rejects("no point", "Ungültige Koordinaten.", (f) =>
        nearestAddressAction(f.frameOperationId, undefined as Bad),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    what3wordsAtAction: "takes only the Rahmeneinsatz-ID",
    what3wordsPositionAction: "takes only the Rahmeneinsatz-ID",
    nearestAddressAction: "takes only the Rahmeneinsatz-ID",
  },
  { db, actAs },
);

async function aFrameOperation() {
  return insertFrameOperation(db(), { name: "Lage", description: null });
}

describe("what3wordsAtAction", () => {
  it("gives the three words of a point, asking with the key of the environment", async () => {
    await actAs("fuehrung");
    const op = await aFrameOperation();

    expect(await what3wordsAtAction(op.id, HAMBURG)).toEqual({
      words: "gefüllt.kleiner.nachmittag",
      nearestPlace: "Hamburg",
      lat: 53.55108,
      lng: 9.993684,
    });
    expect(state.w3wKeys).toEqual([KEY]);
    expect(state.w3wCalls).toEqual([HAMBURG]);
  });

  it("says that What3Words is not set up without a key, asking nothing", async () => {
    vi.stubEnv("W3W_API_KEY", "");
    await actAs("fuehrung");
    const op = await aFrameOperation();

    expect(await what3wordsAtAction(op.id, HAMBURG)).toEqual({
      error: "What3Words ist nicht eingerichtet.",
    });
    expect(state.w3wCalls).toEqual([]);
  });
});

describe("what3wordsPositionAction", () => {
  it("gives the point of three words", async () => {
    await actAs("fuehrung");
    const op = await aFrameOperation();

    const answer = await what3wordsPositionAction(
      op.id,
      "///gefüllt.kleiner.nachmittag",
    );

    expect(answer).toMatchObject({ lat: 53.55108, lng: 9.993684 });
    expect(state.w3wCalls).toEqual(["gefüllt.kleiner.nachmittag"]);
  });

  it("never hands the key to the browser", async () => {
    await actAs("fuehrung");
    const op = await aFrameOperation();
    const answers = [
      await what3wordsPositionAction(op.id, "a.b.c"),
      await what3wordsAtAction(op.id, HAMBURG),
    ];
    expect(JSON.stringify(answers)).not.toContain(KEY);
  });
});

describe("nearestAddressAction", () => {
  it("gives the nearest address of a point", async () => {
    await actAs("fuehrung");
    const op = await aFrameOperation();

    expect(await nearestAddressAction(op.id, HAMBURG)).toEqual({
      label: "Plan, 20095 Hamburg",
      lat: 53.5511,
      lng: 9.9937,
    });
    expect(state.reverseCalls).toEqual([HAMBURG]);
  });
});

describe("in a closed Rahmeneinsatz", () => {
  it("asks no external service", async () => {
    await actAs("fuehrung");
    const op = await aFrameOperation();
    await db().query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [op.id],
    );
    const closed = { error: "Der Rahmeneinsatz ist abgeschlossen." };

    expect(await what3wordsAtAction(op.id, HAMBURG)).toEqual(closed);
    expect(await what3wordsPositionAction(op.id, "a.b.c")).toEqual(closed);
    expect(await nearestAddressAction(op.id, HAMBURG)).toEqual(closed);
    expect(state.w3wCalls).toEqual([]);
    expect(state.reverseCalls).toEqual([]);
  });
});
