import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
  headers: {} as Record<string, string>,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(state.headers),
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
  }),
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { freshDb } from "@/test/db";
import {
  aSignedInUhsTablet,
  aUhs,
  aUhsAccount,
  aUhsTablet,
  SESSION_COOKIE,
  signInHelperDevice,
} from "@/test/patient-device";
import { expectRouteRequiresPatientDevice } from "@/test/route-checks";
import * as route from "./route";

beforeEach(async () => {
  state.db = await freshDb();
  state.cookies.clear();
});

expectRouteRequiresPatientDevice(
  route,
  { GET: { send: () => route.GET() } },
  { signOut: async () => state.cookies.clear() },
);

describe("GET /patienten/events", () => {
  it("streams the changes for a helper signed in with their account", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    state.cookies.set(SESSION_COOKIE, await signInHelperDevice(db, op.id));

    const response = await route.GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    await response.body?.cancel();
  });

  it("streams to the UHS-Leitung only in a session with second factor", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const stationId = await aUhs(db, op.id);
    const plain = await aUhsAccount(db, op.id, stationId, { lead: true });
    state.cookies.set(SESSION_COOKIE, plain.token);
    expect((await route.GET()).status).toBe(403);

    const strong = await aUhsAccount(db, op.id, stationId, {
      lead: true,
      secondFactor: true,
      name: "Uwe Leitung",
    });
    state.cookies.set(SESSION_COOKIE, strong.token);
    const response = await route.GET();
    expect(response.status).toBe(200);
    await response.body?.cancel();
  });

  it("streams to a UHS-Tablet while it is allocated to its UHS", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const stationId = await aUhs(db, op.id);
    const tablet = await aUhsTablet(db, op.id, stationId);
    state.cookies.set(SESSION_COOKIE, tablet.token);

    const response = await route.GET();
    expect(response.status).toBe(200);
    await response.body?.cancel();

    state.cookies.set(
      SESSION_COOKIE,
      (await aUhsTablet(db, op.id, null)).token,
    );
    expect((await route.GET()).status).toBe(403);
  });

  it("does not count as use, so an open page does not keep the device signed in", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    state.cookies.set(
      SESSION_COOKIE,
      (await aSignedInUhsTablet(db, await aUhs(db, op.id), "UHS-Tablet-1"))
        .token,
    );
    await db.query(
      "UPDATE patient_devices SET last_used_at = now() - interval '2 hours'",
    );

    const response = await route.GET();
    await response.body?.cancel();

    const { rows } = await db.query<{ idle: boolean }>(
      "SELECT last_used_at < now() - interval '1 hour' AS idle FROM patient_devices",
    );
    expect(rows).toEqual([{ idle: true }]);
  });
});
