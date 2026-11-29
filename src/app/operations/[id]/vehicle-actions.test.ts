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

import { assignMember } from "@/server/auth/operation-members";
import { listEntries } from "@/server/journal/journal";
import { createVehicle } from "@/server/masterdata/vehicles";
import { insertOperation } from "@/server/operations/operations";
import {
  deployVehicle,
  listOperationVehicles,
} from "@/server/vehicles/operation-vehicles";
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

const {
  acknowledgeSpeechRequestAction,
  deployVehicleAction,
  releaseVehicleAction,
  requestSpeechAction,
  setVehicleCrewAction,
  setVehicleStatusAction,
} = actions;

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
    setVehicleStatusAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        setVehicleStatusAction(NOT_A_UUID, 3),
      ),
      ...[5, 0, 9, "3" as unknown as number, null as unknown as number].map(
        (status) =>
          rejects(
            `status ${String(status)}`,
            "Ungültiger Fahrzeugstatus.",
            (f) => setVehicleStatusAction(f.operationVehicleId, status),
          ),
      ),
    ],
    requestSpeechAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        requestSpeechAction(NOT_A_UUID, 5),
      ),
      ...[1, 9, "5" as unknown as number].map((request) =>
        rejects(
          `Sprechwunsch ${String(request)}`,
          "Ungültiger Sprechwunsch.",
          (f) => requestSpeechAction(f.operationVehicleId, request),
        ),
      ),
    ],
    setVehicleCrewAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        setVehicleCrewAction(NOT_A_UUID, {
          leaders: 0,
          subLeaders: 1,
          crew: 2,
        }),
      ),
      ...[
        { leaders: -1, subLeaders: 0, crew: 0 },
        { leaders: 0, subLeaders: 0, crew: 100 },
        "1/1/2",
        null,
      ].map((crew) =>
        rejects(
          `Besatzung ${JSON.stringify(crew)}`,
          "Die Besatzung muss aus ganzen Zahlen von 0 bis 99 bestehen.",
          (f) => setVehicleCrewAction(f.operationVehicleId, crew as never),
        ),
      ),
    ],
    acknowledgeSpeechRequestAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        acknowledgeSpeechRequestAction(NOT_A_UUID),
      ),
      rejects(
        "a vehicle without Sprechwunsch",
        "Es gibt keinen offenen Sprechwunsch.",
        (f) => acknowledgeSpeechRequestAction(f.operationVehicleId),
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
    setVehicleStatusAction: "takes no Einsatz-ID",
    requestSpeechAction: "takes no Einsatz-ID",
    acknowledgeSpeechRequestAction: "takes no Einsatz-ID",
    setVehicleCrewAction: "takes no Einsatz-ID",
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

  it("lets Mitarbeit change status and Sprechwunsch only in its own Einsatz", async () => {
    const op = await insertOperation(db(), { name: "Lage", description: null });
    const other = await insertOperation(db(), { name: "B", description: null });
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
    const deployed = await deployVehicle(db(), {
      operationId: other.id,
      vehicleId: vehicle.id,
      actor: "anna",
    });
    state.token = await signInAs(db(), "carla", "mitarbeit");
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignMember(db(), op.id, carla.id, "anna");

    for (const call of [
      () => setVehicleStatusAction(deployed.id, 3),
      () => requestSpeechAction(deployed.id, 5),
      () => acknowledgeSpeechRequestAction(deployed.id),
      () =>
        setVehicleCrewAction(deployed.id, {
          leaders: 1,
          subLeaders: 1,
          crew: 2,
        }),
    ]) {
      await expect(call()).rejects.toMatchObject({ redirectTo: "/operations" });
    }
    expect((await listOperationVehicles(db(), other.id))[0].status).toBe(2);

    await assignMember(db(), other.id, carla.id, "anna");
    expect(await setVehicleStatusAction(deployed.id, 3)).toEqual({});
    expect(await requestSpeechAction(deployed.id, 0)).toEqual({});
    expect(await acknowledgeSpeechRequestAction(deployed.id)).toEqual({});
    expect(
      await setVehicleCrewAction(deployed.id, {
        leaders: 1,
        subLeaders: 1,
        crew: 2,
      }),
    ).toEqual({});
    expect(
      (await listEntries(db(), other.id))
        .filter((e) => e.author === "carla")
        .map((e) => e.type),
    ).toEqual([
      "fahrzeugstatus",
      "sprechwunsch",
      "sprechwunsch-quittiert",
      "besatzung-geändert",
    ]);
  });
});
