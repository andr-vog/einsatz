import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { findRoomDevice, redeemRoomCode } from "@/server/staging/room-devices";
import { createStation } from "@/server/strength/stations";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./room-device-actions";

const { createRoomCodeAction, signOutRoomDevicesAction } = actions;
const db = () => state.db as Db;
const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["createRoomCodeAction", "signOutRoomDevicesAction"],
});

expectBadCallsRejected(
  actions,
  {
    createRoomCodeAction: [
      rejects("a non-UUID Stellen-ID", INVALID_ID, () =>
        createRoomCodeAction(NOT_A_UUID),
      ),
      rejects(
        "a Stelle that is no Bereitstellungsraum",
        "Raumgeräte gibt es nur für Bereitstellungsräume.",
        (f) => createRoomCodeAction(f.stationId),
      ),
    ],
    signOutRoomDevicesAction: [
      rejects("a non-UUID Stellen-ID", INVALID_ID, () =>
        signOutRoomDevicesAction(NOT_A_UUID),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createRoomCodeAction: "takes no Rahmeneinsatz-ID",
    signOutRoomDevicesAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("room device actions", () => {
  async function aRoom() {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    const room = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    return { op, room };
  }

  it("hands out a code that signs in one device, in the name of the user", async () => {
    state.token = await signInAs(db(), "chef");
    const { op, room } = await aRoom();

    const result = await createRoomCodeAction(room.id);

    expect(result.expiresAt).toEqual(expect.any(String));
    const { token } = await redeemRoomCode(db(), { code: result.code ?? "" });
    expect(await findRoomDevice(db(), token)).not.toBeNull();
    expect(
      (await listLogEntries(db(), op.id)).find(
        (e) => e.kind === "raumcode-erzeugt",
      ),
    ).toMatchObject({ actor: "chef" });
  });

  it("signs out the devices of the room", async () => {
    state.token = await signInAs(db(), "chef");
    const { room } = await aRoom();
    const { code } = await createRoomCodeAction(room.id);
    const { token } = await redeemRoomCode(db(), { code: code ?? "" });

    expect(await signOutRoomDevicesAction(room.id)).toEqual({});

    expect(await findRoomDevice(db(), token)).toBeNull();
  });
});
