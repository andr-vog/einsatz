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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { listEntries } from "@/server/journal/journal";
import { createVehicle } from "@/server/masterdata/vehicles";
import { insertOperation } from "@/server/operations/operations";
import { listOperationVehicles } from "@/server/vehicles/operation-vehicles";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./vehicle-actions";

const { deployVehicleAction, releaseVehicleAction } = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["deployVehicleAction", "releaseVehicleAction"],
});

expectBadCallsRejected(
  actions,
  {
    deployVehicleAction: [
      rejects("a non-UUID Einsatz-ID", INVALID_ID, (f) =>
        deployVehicleAction(NOT_A_UUID, f.vehicleId),
      ),
      rejects("a non-UUID Fahrzeug-ID", INVALID_ID, (f) =>
        deployVehicleAction(f.operationId, NOT_A_UUID),
      ),
      rejects(
        "an unknown Fahrzeug",
        "Fahrzeug nicht gefunden oder deaktiviert.",
        (f) =>
          deployVehicleAction(
            f.operationId,
            "00000000-0000-0000-0000-000000000099",
          ),
      ),
    ],
    releaseVehicleAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        releaseVehicleAction(NOT_A_UUID),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    deployVehicleAction: "takes the Einsatz-ID and Stammdaten",
    releaseVehicleAction: "takes no Einsatz-ID",
  },
  { db, actAs },
);

describe("vehicle actions", () => {
  it("deploys and releases a vehicle in the name of the logged-in user and tells the open views", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertOperation(db(), { name: "Lage", description: null });
    const vehicle = await createVehicle(
      db(),
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );

    const { events } = await liveEventsFor(op.id, async () => {
      expect(await deployVehicleAction(op.id, vehicle.id)).toEqual({});
    });
    expect(events).toBe(1);
    const [deployed] = await listOperationVehicles(db(), op.id);
    expect(await releaseVehicleAction(deployed.id)).toEqual({});

    expect(await listOperationVehicles(db(), op.id)).toEqual([]);
    expect(
      (await listEntries(db(), op.id))
        .filter((e) => e.type.startsWith("fahrzeug"))
        .map((e) => [e.text, e.author]),
    ).toEqual([
      ["RK 83/1 eingesetzt", "anna"],
      ["RK 83/1 herausgelöst", "anna"],
    ]);
  });

  it("reports a vehicle deployed already as a form error", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertOperation(db(), { name: "Lage", description: null });
    const vehicle = await createVehicle(
      db(),
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );
    await deployVehicleAction(op.id, vehicle.id);
    expect(await deployVehicleAction(op.id, vehicle.id)).toEqual({
      error: "Das Fahrzeug „RK 83/1“ ist bereits eingesetzt.",
    });
  });
});
