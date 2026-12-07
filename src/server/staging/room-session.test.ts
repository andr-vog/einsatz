import { beforeEach, describe, expect, it, vi } from "vitest";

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

import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import { aRoomTablet, SESSION_COOKIE } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import { currentRoomDevice } from "./room-session";

const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.cookies.clear();
});

describe("currentRoomDevice", () => {
  it("finds the BR-Tablet of the session with its room", async () => {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    const room = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    state.cookies.set(
      SESSION_COOKIE,
      (await aRoomTablet(db(), op.id, room.id, "BR-Tablet-1")).token,
    );

    expect(await currentRoomDevice()).toMatchObject({
      roomName: "BR Nord",
      tabletName: "BR-Tablet-1",
    });
  });

  it("knows no device without a session or for a user", async () => {
    expect(await currentRoomDevice()).toBeNull();
    state.cookies.set(SESSION_COOKIE, await signIn(db(), "fuehrung"));
    expect(await currentRoomDevice()).toBeNull();
  });
});
