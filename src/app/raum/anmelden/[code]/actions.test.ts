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
    set: (name: string, value: string) => state.cookies.set(name, value),
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  createRoomCode,
  findRoomDevice,
  INVALID_ROOM_CODE,
} from "@/server/staging/room-devices";
import { createStation } from "@/server/strength/stations";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresRoomDevice,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const { redeemRoomCodeAction } = actions;
const db = () => state.db as Db;

const actAs: ActAs = async (caller) => {
  state.cookies.clear();
  if (caller !== "anonymous") {
    state.cookies.set("einsatz_session", await signIn(db(), caller));
  }
};

beforeEach(async () => {
  state.db = await freshDb();
  state.cookies.clear();
});

expectEveryActionRequiresRoomDevice(actions, {
  public: ["redeemRoomCodeAction"],
  signOut: async () => state.cookies.clear(),
});

expectBadCallsRejected(
  actions,
  {
    redeemRoomCodeAction: [
      rejects("no code", INVALID_ROOM_CODE, () =>
        redeemRoomCodeAction(undefined as Bad),
      ),
      rejects("an unknown code", INVALID_ROOM_CODE, () =>
        redeemRoomCodeAction("x".repeat(43)),
      ),
    ],
  },
  { db, actAs },
);

describe("redeemRoomCodeAction", () => {
  it("signs the device in without a login and leads into the room", async () => {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    const room = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const { code } = await createRoomCode(db(), {
      stationId: room.id,
      actor: "chef",
    });

    await expect(redeemRoomCodeAction(code)).rejects.toMatchObject({
      redirectTo: "/raum",
    });

    const token = state.cookies.get("einsatz_raum") ?? "";
    expect(await findRoomDevice(db(), token)).toMatchObject({
      roomName: "BR Nord",
    });
    expect(await redeemRoomCodeAction(code)).toEqual({
      error: INVALID_ROOM_CODE,
    });
  });
});
