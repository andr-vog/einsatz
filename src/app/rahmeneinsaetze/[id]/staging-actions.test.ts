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

import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import { listStagingStays } from "@/server/staging/staging-stays";
import { createStation } from "@/server/strength/stations";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./staging-actions";

const { acceptVehicleAction, departVehicleAction } = actions;

const ARRIVAL = {
  callSign: "Florian 1/44",
  vehicleType: "LF 20",
  organizationalUnitName: null,
  crew: { leaders: 1, subLeaders: 1, crew: 7 },
  arrivedAt: null,
  contactName: null,
  contactPhone: null,
  note: null,
};

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    acceptVehicleAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, (f) =>
        acceptVehicleAction(NOT_A_UUID, f.stationId, ARRIVAL),
      ),
      rejects("a non-UUID Stellen-ID", INVALID_ID, (f) =>
        acceptVehicleAction(f.frameOperationId, NOT_A_UUID, ARRIVAL),
      ),
      rejects("an arrival of null", "Ungültige Annahme.", (f) =>
        acceptVehicleAction(f.frameOperationId, f.stationId, null as Bad),
      ),
      rejects(
        "a Stelle that is no Bereitstellungsraum",
        "Bereitstellungsraum nicht gefunden.",
        (f) => acceptVehicleAction(f.frameOperationId, f.stationId, ARRIVAL),
      ),
    ],
    departVehicleAction: [
      rejects("a non-UUID Aufenthalts-ID", INVALID_ID, () =>
        departVehicleAction(NOT_A_UUID, { kind: "entlassen" }, null),
      ),
      rejects("an unknown target", "Ungültiger Abgang.", (f) =>
        departVehicleAction(f.stationId, { kind: "flug" } as Bad, null),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    acceptVehicleAction: {
      error: "Bereitstellungsraum nicht gefunden.",
      call: (o, other) => acceptVehicleAction(other, o.stagingRoomId, ARRIVAL),
    },
    departVehicleAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

async function aRoom() {
  const op = await insertFrameOperation(db(), {
    name: "Lage",
    description: null,
  });
  const room = await createStation(db(), {
    frameOperationId: op.id,
    name: "BR Nord",
    kind: "bereitstellungsraum",
    author: "anna",
  });
  return { op, room };
}

describe("staging actions", () => {
  it("accepts a vehicle and lets it depart in the name of the logged-in user", async () => {
    state.token = await signInAs(db(), "anna");
    const { op, room } = await aRoom();

    expect(await acceptVehicleAction(op.id, room.id, ARRIVAL)).toEqual({});
    const [stay] = await listStagingStays(db(), op.id);
    expect(
      await departVehicleAction(
        stay.id,
        { kind: "sonstiges", note: "zur Wache" },
        null,
      ),
    ).toEqual({});

    expect(
      (await listEntries(db(), op.id)).slice(-2).map((e) => [e.text, e.author]),
    ).toEqual([
      ["Florian 1/44 in BR Nord eingetroffen", "anna"],
      ["Florian 1/44 hat BR Nord verlassen: zur Wache", "anna"],
    ]);
  });

  it("refuses a room of another Rahmeneinsatz", async () => {
    await actAs("fuehrung");
    const { room } = await aRoom();
    const other = await insertFrameOperation(db(), {
      name: "Andere",
      description: null,
    });

    expect(await acceptVehicleAction(other.id, room.id, ARRIVAL)).toEqual({
      error: "Bereitstellungsraum nicht gefunden.",
    });
  });

  it("lets Mitarbeit accept only in a Rahmeneinsatz it is assigned to", async () => {
    await actAs("mitarbeit");
    const { op, room } = await aRoom();

    await expect(
      acceptVehicleAction(op.id, room.id, ARRIVAL),
    ).rejects.toMatchObject({ redirectTo: "/rahmeneinsaetze" });

    const user = await findUserBySessionToken(db(), state.token as string);
    await assignMember(db(), op.id, user?.id as string, "lead");
    expect(await acceptVehicleAction(op.id, room.id, ARRIVAL)).toEqual({});
  });
});
