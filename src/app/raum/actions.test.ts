import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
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

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { listEntries } from "@/server/journal/journal";
import {
  acceptVehicle,
  listStagingStays,
} from "@/server/staging/staging-stays";
import { createStation } from "@/server/strength/stations";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresRoomDevice,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { aRoomTablet, aRoomTabletOf } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const { acceptVehicleAsRoomAction, departVehicleAsRoomAction } = actions;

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

const db = () => state.db as Db;

/** Meldet ein BR-Tablet an, das dem Raum zugeteilt ist. */
async function signInRoomDevice(stationId: string): Promise<void> {
  state.cookies.set("einsatz_session", await aRoomTabletOf(db(), stationId));
}

/** Ein Nutzer ist angemeldet – zählt für Raum-Actions nicht. */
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
  signOut: async () => {
    // Auch mit einer Nutzer-Sitzung: Raum-Actions kennen nur BR-Tablets.
    await actAs("admin");
  },
});

expectBadCallsRejected(
  actions,
  {
    acceptVehicleAsRoomAction: [
      rejects("no call sign", "Der Funkrufname fehlt.", () =>
        acceptVehicleAsRoomAction({ ...ARRIVAL, callSign: "" }),
      ),
      rejects("no arrival", "Ungültige Annahme.", () =>
        acceptVehicleAsRoomAction(undefined as Bad),
      ),
    ],
    departVehicleAsRoomAction: [
      rejects("a non-UUID Aufenthalt", INVALID_ID, () =>
        departVehicleAsRoomAction(NOT_A_UUID, { kind: "entlassen" }, null),
      ),
      rejects("an unknown Aufenthalt", "Aufenthalt nicht gefunden.", () =>
        departVehicleAsRoomAction(
          "00000000-0000-0000-0000-000000000001",
          { kind: "entlassen" },
          null,
        ),
      ),
    ],
  },
  {
    db,
    actAs,
    prepare: (fixture) => signInRoomDevice(fixture.stagingRoomId),
  },
);

describe("as BR-Tablet (Funktionskonto)", () => {
  async function aRoomWithDevice() {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    const room = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    await signInRoomDevice(room.id);
    return { op, room };
  }

  it("accepts a vehicle in its room under the name of the room and of the tablet", async () => {
    const { op, room } = await aRoomWithDevice();

    expect(await acceptVehicleAsRoomAction(ARRIVAL)).toEqual({});

    expect(await listStagingStays(db(), op.id)).toMatchObject([
      {
        stationId: room.id,
        callSign: "Florian 1/44",
        acceptedBy: "BR Nord · BR-Tablet-1",
      },
    ]);
    expect((await listEntries(db(), op.id)).at(-1)).toMatchObject({
      author: "BR Nord · BR-Tablet-1",
      text: "Florian 1/44 in BR Nord eingetroffen",
    });
    expect((await listLogEntries(db(), op.id)).at(-1)).toMatchObject({
      kind: "fahrzeug-angenommen",
      actor: "BR Nord · BR-Tablet-1",
    });
  });

  it("records the departure from its room", async () => {
    const { op } = await aRoomWithDevice();
    await acceptVehicleAsRoomAction(ARRIVAL);
    const [stay] = await listStagingStays(db(), op.id);

    expect(
      await departVehicleAsRoomAction(stay.id, { kind: "entlassen" }, null),
    ).toEqual({});

    expect((await listStagingStays(db(), op.id))[0].departure).toBe(
      "entlassen",
    );
    expect(
      (await listLogEntries(db(), op.id)).find(
        (e) => e.kind === "fahrzeug-abgegangen",
      ),
    ).toMatchObject({ actor: "BR Nord · BR-Tablet-1" });
  });

  it("does not touch a vehicle in another room", async () => {
    const { op } = await aRoomWithDevice();
    const süd = await createStation(db(), {
      frameOperationId: op.id,
      name: "BR Süd",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const elsewhere = await acceptVehicle(db(), {
      frameOperationId: op.id,
      stationId: süd.id,
      arrival: ARRIVAL,
      actor: "anna",
    });

    expect(
      await departVehicleAsRoomAction(
        elsewhere.id,
        { kind: "entlassen" },
        null,
      ),
    ).toEqual({ error: "Aufenthalt nicht gefunden." });
    expect((await listStagingStays(db(), op.id))[0].departedAt).toBeNull();
  });
});

describe("as BR-Tablet without an allocation", () => {
  it("does nothing without an allocation", async () => {
    const op = await createFrameOperation(db(), { name: "Hochwasser" });
    state.cookies.set(
      "einsatz_session",
      (await aRoomTablet(db(), op.id, null)).token,
    );
    expect(await acceptVehicleAsRoomAction(ARRIVAL)).toMatchObject({
      error: expect.any(String),
    });
  });
});
