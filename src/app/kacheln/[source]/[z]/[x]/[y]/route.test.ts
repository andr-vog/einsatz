import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { aDisplayDevice } from "@/test/patient-device";
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const get = (z: string, x: string, y: string, source = "basemap") =>
  GET(new Request("http://localhost/"), routeParams({ source, z, x, y }));

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signIn(db());
};

const upstream = vi.fn(
  async (_url: string) =>
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "image/png" },
    }),
);

beforeEach(async () => {
  state.db = await freshDb();
  vi.stubGlobal("fetch", upstream);
  upstream.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

expectRouteRequiresLogin(
  route,
  {
    GET: {
      send: () => get("1", "0", "0.png"),
      answer: { redirectTo: "/login" },
    },
  },
  { sendAs },
);

describe("tile route", () => {
  it("serves a signed-in user the tile from basemap.de", async () => {
    await sendAs("user");

    const response = await get("3", "4", "2.png");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(upstream).toHaveBeenCalledWith(
      "https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/3/2/4.png",
      expect.anything(),
    );
  });

  it("serves a display only while it is allocated to a Rahmeneinsatz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    state.token = (await aDisplayDevice(db())).token;
    await expect(get("3", "4", "2.png")).rejects.toMatchObject({
      redirectTo: "/geraet",
    });

    state.token = (await aDisplayDevice(db(), op.id)).token;
    expect((await get("3", "4", "2.png")).status).toBe(200);
  });

  it("answers 404 for a tile that does not exist, without asking a tile server", async () => {
    await sendAs("user");

    expect((await get("3", "8", "0.png")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("answers 404 for a source it does not know, without asking a tile server", async () => {
    await sendAs("user");

    expect((await get("3", "4", "2.png", "maptiler")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
});
