import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Routen-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { recordTrackPoints } from "@/server/tracks/track-points";
import { freshDb } from "@/test/db";
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";
const SYMBOL = "7b5d3c1e-2f4a-4b6c-8d9e-0a1b2c3d4e5f";

const get = (id: string) =>
  GET(new Request(`http://localhost/rahmeneinsaetze/${id}/spuren`), {
    params: routeParams({ id }).params,
  });

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signIn(db());
};

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectRouteRequiresLogin(
  route,
  { GET: { send: () => get(NO_SUCH_ID), answer: { redirectTo: "/login" } } },
  { sendAs },
);

async function withTrack(name = "Stadtlauf") {
  const op = await createFrameOperation(db(), { name });
  await recordTrackPoints(db(), [
    {
      frameOperationId: op.id,
      mapSymbolId: SYMBOL,
      traccarDeviceId: 7,
      label: "RK 83/1",
      lat: 48.9,
      lng: 9.2,
      at: new Date("2026-12-06T10:00:00Z"),
    },
  ]);
  return op;
}

describe("GET /rahmeneinsaetze/[id]/spuren", () => {
  it("serves the Fahrzeugspuren as JSON, also to a Führungsassistenz", async () => {
    state.token = await signIn(db(), "fuehrung");
    const op = await withTrack();

    const response = await get(op.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual([
      {
        mapSymbolId: SYMBOL,
        traccarDeviceId: 7,
        label: "RK 83/1",
        points: [{ lat: 48.9, lng: 9.2, at: "2026-12-06T10:00:00.000Z" }],
      },
    ]);
  });

  it("answers 404 for an ID that is not a UUID", async () => {
    state.token = await signIn(db());
    expect((await get("op-1")).status).toBe(404);
  });

  it("sends a Führungsassistenz of another Rahmeneinsatz to the overview", async () => {
    const op = await withTrack();
    state.token = await signIn(db(), "fuehrungsassistenz");

    await expect(get(op.id)).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });
  });
});
