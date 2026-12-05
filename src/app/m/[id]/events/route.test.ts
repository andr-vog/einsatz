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

import { deleteSession } from "@/server/auth/sessions";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import {
  elapse,
  expectAccepted,
  useStreamClock,
  WITHIN_A_HEARTBEAT,
} from "@/test/live-connections";
import { expectRouteRequiresEinsatzleiterMobil } from "@/test/route-checks";
import { signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;
let frameOperationId: string;

const openLiveEvents = (id = frameOperationId) =>
  GET(new Request("http://localhost/"), routeParams({ id }));

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

beforeEach(async () => {
  state.db = await freshDb();
  frameOperationId = (
    await insertFrameOperation(db(), { name: "Lage", description: null })
  ).id;
});

expectRouteRequiresEinsatzleiterMobil(
  route,
  { GET: { send: () => openLiveEvents() } },
  { actAs },
);

describe("a Live-Verbindung of the mobile view", () => {
  useStreamClock();

  beforeEach(() => actAs("einsatzleiter_mobil"));

  it("is kept by no cache", async () => {
    const res = await openLiveEvents();
    expect(res.headers.get("cache-control")).toBe("no-store, no-transform");
    expectAccepted(res);
  });

  it("ends within 30 seconds once the session is gone", async () => {
    const stream = expectAccepted(await openLiveEvents());
    await elapse(WITHIN_A_HEARTBEAT);
    expect(stream.ended()).toBe(false);

    await deleteSession(db(), state.token as string);
    await elapse(WITHIN_A_HEARTBEAT);

    expect(stream.ended()).toBe(true);
  });

  it("ends within 30 seconds once its Rahmeneinsatz has been closed for 24 hours", async () => {
    const stream = expectAccepted(await openLiveEvents());
    await closeFrameOperation(db(), frameOperationId);
    await elapse(WITHIN_A_HEARTBEAT);
    expect(stream.ended()).toBe(false);

    await backdateClosing(db(), frameOperationId, "25 hours");
    await elapse(WITHIN_A_HEARTBEAT);

    expect(stream.ended()).toBe(true);
  });

  it("lets ten in per session and refuses the eleventh", async () => {
    const open = await Promise.all(
      Array.from({ length: 10 }, async () =>
        expectAccepted(await openLiveEvents()),
      ),
    );
    expect((await openLiveEvents()).status).toBe(429);
    await open[0].close();
    expectAccepted(await openLiveEvents());
  });
});
