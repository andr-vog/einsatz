import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
  }),
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createRoomCode, redeemRoomCode } from "@/server/staging/room-devices";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import { aRoomTablet } from "@/test/patient-device";
import { expectRouteRequiresRoomDevice } from "@/test/route-checks";
import * as route from "./route";

beforeEach(async () => {
  state.db = await freshDb();
  state.cookies.clear();
});

expectRouteRequiresRoomDevice(
  route,
  { GET: { send: () => route.GET() } },
  { signOut: async () => state.cookies.clear() },
);

describe("GET /raum/events", () => {
  it("streams the changes for a BR-Tablet allocated to its room, not without", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    state.cookies.set(
      "einsatz_session",
      (await aRoomTablet(db, op.id, room.id)).token,
    );

    const response = await route.GET();
    expect(response.status).toBe(200);
    await response.body?.cancel();

    state.cookies.set(
      "einsatz_session",
      (await aRoomTablet(db, op.id, null)).token,
    );
    expect((await route.GET()).status).toBe(403);
  });

  it("streams the changes for a signed-in Raumgerät", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const { code } = await createRoomCode(db, {
      stationId: room.id,
      actor: "chef",
    });
    state.cookies.set(
      "einsatz_raum",
      (await redeemRoomCode(db, { code })).token,
    );

    const response = await route.GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    await response.body?.cancel();
  });
});
