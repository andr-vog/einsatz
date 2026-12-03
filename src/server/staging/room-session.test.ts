import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type CookieOptions = Record<string, unknown>;

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookieJar: new Map<string, { value: string; options?: CookieOptions }>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => state.cookieJar.get(name),
    set: (name: string, value: string, options?: CookieOptions) => {
      state.cookieJar.set(name, { value, options });
    },
  }),
}));

import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import { createRoomCode, redeemRoomCode } from "./room-devices";
import { currentRoomDevice, setRoomCookie } from "./room-session";

async function aDeviceToken(db: Db): Promise<string> {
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
  return (await redeemRoomCode(db, { code })).token;
}

beforeEach(async () => {
  state.db = await freshDb();
  state.cookieJar.clear();
});
afterEach(() => vi.unstubAllEnvs());

describe("setRoomCookie", () => {
  it("keeps the cookie under /raum only, strict and http-only", async () => {
    await setRoomCookie("tok");

    expect([...state.cookieJar.keys()]).toEqual(["einsatz_raum"]);
    expect(state.cookieJar.get("einsatz_raum")?.options).toMatchObject({
      path: "/raum",
      httpOnly: true,
      sameSite: "strict",
      secure: false,
    });
  });

  it("names it __Secure-einsatz_raum in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await setRoomCookie("tok");

    expect([...state.cookieJar.keys()]).toEqual(["__Secure-einsatz_raum"]);
    expect(state.cookieJar.get("__Secure-einsatz_raum")?.options).toMatchObject(
      { secure: true },
    );
  });
});

describe("currentRoomDevice", () => {
  it("finds the device of the cookie", async () => {
    await setRoomCookie(await aDeviceToken(state.db as Db));

    expect(await currentRoomDevice()).toMatchObject({
      roomName: "BR Nord",
      number: 1,
    });
  });

  it("knows no device without the cookie or with an unknown token", async () => {
    expect(await currentRoomDevice()).toBeNull();
    await setRoomCookie("nichts");
    expect(await currentRoomDevice()).toBeNull();
  });
});
