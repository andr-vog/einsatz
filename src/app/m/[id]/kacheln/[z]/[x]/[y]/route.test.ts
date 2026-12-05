import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectRouteRequiresEinsatzleiterMobil } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
let frameOperationId: string;

const get = (z = "1", x = "0", y = "0.png", id = frameOperationId) =>
  GET(new Request("http://localhost/"), routeParams({ id, z, x, y }));

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

const upstream = vi.fn(
  async (_url: string) =>
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "image/png" },
    }),
);

beforeEach(async () => {
  state.db = await freshDb();
  frameOperationId = (
    await insertFrameOperation(db(), { name: "Lage", description: null })
  ).id;
  vi.stubEnv("MAPTILER_API_KEY", "geheim");
  vi.stubGlobal("fetch", upstream);
  upstream.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

expectRouteRequiresEinsatzleiterMobil(
  route,
  { GET: { send: () => get() } },
  { actAs },
);

describe("mobile tile route", () => {
  it("serves the tile to Einsatzleiter mobil and keeps it out of the browser cache", async () => {
    await actAs("einsatzleiter_mobil");

    const response = await get("5", "17", "10.png");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("answers 404 for a tile that does not exist", async () => {
    await actAs("einsatzleiter_mobil");
    expect((await get("25", "0", "0.png")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a Rahmeneinsatz in Vorbereitung", async () => {
    await actAs("einsatzleiter_mobil");
    const planned = await insertFrameOperation(db(), {
      name: "Fest",
      description: null,
      status: "planned",
    });
    expect((await get("5", "17", "11.png", planned.id)).status).toBe(403);
  });
});
