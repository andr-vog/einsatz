import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
  }),
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { freshDb } from "@/test/db";
import { PATIENT_COOKIE, signInHelperDevice } from "@/test/patient-device";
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
  it("streams the changes for a signed-in Helfergerät", async () => {
    const db = state.db as Db;
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    state.cookies.set(PATIENT_COOKIE, await signInHelperDevice(db, op.id));

    const response = await route.GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    await response.body?.cancel();
  });
});
