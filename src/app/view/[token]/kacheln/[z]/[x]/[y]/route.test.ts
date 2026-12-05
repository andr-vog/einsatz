import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createViewLink, revokeViewLink } from "@/server/viewlinks/view-links";
import { freshDb } from "@/test/db";
import { expectRouteRequiresToken } from "@/test/route-checks";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
const get = (token: string, z = "1", x = "0", y = "0.png") =>
  GET(new Request("http://localhost/"), routeParams({ token, z, x, y }));

const upstream = vi.fn(
  async (_url: string) =>
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "image/png" },
    }),
);

beforeEach(async () => {
  state.db = await freshDb();
  vi.stubEnv("MAPTILER_API_KEY", "geheim");
  vi.stubGlobal("fetch", upstream);
  upstream.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

expectRouteRequiresToken(route, { GET: { send: (token) => get(token) } });

async function viewLink() {
  const op = await insertFrameOperation(db(), {
    name: "Lage",
    description: null,
  });
  return createViewLink(db(), { frameOperationId: op.id, label: "Leitstelle" });
}

describe("view tile route", () => {
  it("serves the tile for a valid view link", async () => {
    const link = await viewLink();

    const response = await get(link.token, "5", "17", "10.png");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it("answers 404 for a tile that does not exist", async () => {
    const link = await viewLink();

    expect((await get(link.token, "25", "0", "0.png")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a revoked view link", async () => {
    const link = await viewLink();
    await revokeViewLink(db(), link.frameOperationId, link.id, "chef");

    expect((await get(link.token, "5", "17", "11.png")).status).toBe(403);
  });
});
