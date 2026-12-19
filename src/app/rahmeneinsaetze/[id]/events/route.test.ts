import { beforeEach, describe, expect, it, vi } from "vitest";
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
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { setAccountActive } from "@/server/auth/account-admin";
import { createSession } from "@/server/auth/login";
import {
  deleteOtherSessionsOfUser,
  deleteSession,
  findUserBySessionToken,
} from "@/server/auth/sessions";
import { endDeviceAllocation } from "@/server/devices/device-allocations";
import { recentlyLost } from "@/server/events/frame-operation-presence";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { endAssignment } from "@/server/helfer/assignments";
import { freshDb } from "@/test/db";
import {
  elapse,
  expectAccepted,
  useStreamClock,
  WITHIN_A_HEARTBEAT,
} from "@/test/live-connections";
import { aDisplayDevice } from "@/test/patient-device";
import { expectRouteRequiresLogin, type SendAs } from "@/test/route-checks";
import { assignAsAssistant, lastSignedIn, signIn } from "@/test/sign-in";
import { routeParams } from "@/test/upload-request";
import * as route from "./route";
import { GET } from "./route";

const db = () => state.db as Db;

let frameOperationId: string;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = await signIn(db());
  frameOperationId = await newFrameOperation();
});

async function newFrameOperation(): Promise<string> {
  return (await insertFrameOperation(db(), { name: "Lage", description: null }))
    .id;
}

const sendAs: SendAs = async (caller) => {
  if (caller === "anonymous") state.token = undefined;
  else if (caller === "an unknown session") state.token = "no-such-session";
  else state.token = await signIn(db());
};

const openLiveEvents = (id: string) =>
  GET(new Request("http://localhost/"), routeParams({ id }));

expectRouteRequiresLogin(
  route,
  {
    GET: {
      send: () => openLiveEvents("op-1"),
      answer: { redirectTo: "/login" },
    },
  },
  { sendAs },
);

describe("GET /rahmeneinsaetze/[id]/events", () => {
  it("answers 404 for an Rahmeneinsatz that does not exist", async () => {
    const response = await openLiveEvents(
      "00000000-0000-4000-8000-000000000000",
    );

    expect(response.status).toBe(404);
  });
});

describe("a Live-Verbindung of the Lageansicht", () => {
  useStreamClock();

  const openLageansicht = async (id = frameOperationId) =>
    expectAccepted(await openLiveEvents(id));

  async function signedInUserId(): Promise<string> {
    return (await findUserBySessionToken(db(), state.token!))!.id;
  }

  it("stays open while access remains", async () => {
    const stream = await openLageansicht();
    await elapse(WITHIN_A_HEARTBEAT);
    expect(stream.ended()).toBe(false);
  });

  it.each([
    ["after Abmelden", (token: string) => deleteSession(db(), token)],
    [
      "after the session ran out unused",
      () =>
        db().query(
          "UPDATE sessions SET last_seen_at = now() - interval '2 days'",
        ),
    ],
    [
      "after the session expired",
      () =>
        db().query("UPDATE sessions SET expires_at = now() - interval '1 s'"),
    ],
  ])("ends within 30 seconds %s", async (_, endSession) => {
    const stream = await openLageansicht();
    await endSession(state.token!);
    await elapse(WITHIN_A_HEARTBEAT);
    expect(stream.ended()).toBe(true);
  });

  it("ends within 30 seconds after „Überall abmelden“ on another device, but not on that device", async () => {
    const userId = await signedInUserId();
    const stream = await openLageansicht();
    state.token = (await createSession(db(), userId)).token;
    const otherDevice = await openLageansicht();

    await deleteOtherSessionsOfUser(db(), userId, state.token);
    await elapse(WITHIN_A_HEARTBEAT);

    expect(stream.ended()).toBe(true);
    expect(otherDevice.ended()).toBe(false);
  });

  it("ends within 30 seconds after the user was deactivated, but not another user's", async () => {
    const userId = await signedInUserId();
    const stream = await openLageansicht();
    state.token = await signIn(db());
    const otherUsersStream = await openLageansicht();

    await setAccountActive(db(), userId, false, {
      id: "00000000-0000-0000-0000-0000000000ad",
      username: "admin",
    });
    await elapse(WITHIN_A_HEARTBEAT);

    expect(stream.ended()).toBe(true);
    expect(otherUsersStream.ended()).toBe(false);
  });

  it("lets in a Führungsassistenz only while assigned, and ends within 30 seconds once the Einteilung ends", async () => {
    state.token = await signIn(db(), "fuehrungsassistenz");
    const carla = lastSignedIn();
    await expect(openLiveEvents(frameOperationId)).rejects.toMatchObject({
      redirectTo: "/uebersicht",
    });

    await assignAsAssistant(db(), frameOperationId, carla);
    const stream = await openLageansicht();
    await endAssignment(db(), frameOperationId, carla, "anna");
    await elapse(WITHIN_A_HEARTBEAT);

    expect(stream.ended()).toBe(true);
  });

  it("lets in a display only while allocated, and ends within 30 seconds once the allocation ends", async () => {
    const other = await newFrameOperation();
    const display = await aDisplayDevice(db(), frameOperationId);
    state.token = display.token;
    await expect(openLiveEvents(other)).rejects.toMatchObject({
      redirectTo: "/geraet",
    });

    const stream = await openLageansicht();
    await endDeviceAllocation(db(), frameOperationId, display.userId, "anna");
    await elapse(WITHIN_A_HEARTBEAT);

    expect(stream.ended()).toBe(true);
  });

  it("stays open after its Rahmeneinsatz was closed", async () => {
    const stream = await openLageansicht();
    await closeFrameOperation(db(), frameOperationId);
    await elapse(WITHIN_A_HEARTBEAT);
    expect(stream.ended()).toBe(false);
  });

  it("lets ten in per user, refuses the eleventh, and lets the next in once one closes", async () => {
    const open = await Promise.all(
      Array.from({ length: 10 }, () => openLageansicht()),
    );

    expect((await openLiveEvents(frameOperationId)).status).toBe(429);

    await open[0].close();
    expectAccepted(await openLiveEvents(frameOperationId));
  });

  it("tells the Abschluss who lost the connection and did not come back", async () => {
    const stream = await openLageansicht();
    const { username } = (await findUserBySessionToken(db(), state.token!))!;
    expect(recentlyLost(frameOperationId)).toEqual([]);

    await stream.close();

    expect(recentlyLost(frameOperationId)).toEqual([
      { name: username, lostAt: expect.any(Date) },
    ]);
  });

  it("still lets another user in when one user is at the limit", async () => {
    await Promise.all(Array.from({ length: 10 }, () => openLageansicht()));
    state.token = await signIn(db());
    expectAccepted(await openLiveEvents(frameOperationId));
  });
});
