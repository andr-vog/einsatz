import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { backdateClosing } from "@/test/closing";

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
vi.mock("@/server/geocoder/geocode-service", () => ({
  geocodeQueryForTokenLink: vi.fn(),
}));

import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { geocodeQueryForTokenLink } from "@/server/geocoder/geocode-service";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectRouteRequiresEinsatzleiterMobil } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
let frameOperationId: string;

const call = (q = "Rathaus", id = frameOperationId) =>
  GET(new Request(`http://localhost/?q=${q}`), routeParams({ id }));

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

beforeEach(async () => {
  state.db = await freshDb();
  frameOperationId = (
    await insertFrameOperation(db(), { name: "Lage", description: null })
  ).id;
  vi.mocked(geocodeQueryForTokenLink).mockImplementation(async (q) => [
    { label: q, lat: 53.5, lng: 9.9 },
  ]);
});

expectRouteRequiresEinsatzleiterMobil(
  route,
  { GET: { send: () => call() } },
  { actAs },
);

describe("mobile geocode route", () => {
  it("returns the geocoder hits to Einsatzleiter mobil, kept by no cache", async () => {
    await actAs("einsatzleiter_mobil");

    const res = await call("Rathaus");

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual([
      { label: "Rathaus", lat: 53.5, lng: 9.9 },
    ]);
  });

  it("refuses a Rahmeneinsatz closed more than 24 hours ago", async () => {
    await actAs("einsatzleiter_mobil");
    await closeFrameOperation(db(), frameOperationId);
    await backdateClosing(db(), frameOperationId, "25 hours");

    const res = await call();

    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
