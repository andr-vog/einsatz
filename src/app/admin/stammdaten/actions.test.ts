import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import type { TraccarDevice } from "@/server/traccar/traccar-client";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  devices: null as null | (() => Promise<TraccarDevice[]>),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: () => (state.token ? { value: state.token } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("@/server/traccar/traccar", () => ({
  traccar: () =>
    state.devices ? { client: { devices: state.devices } } : null,
}));

import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { listOrganizationalUnits } from "@/server/masterdata/organizational-units";
import { listVehicleTypes } from "@/server/masterdata/vehicle-types";
import { listVehicles } from "@/server/masterdata/vehicles";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInAs } from "@/test/sign-in";
import type { VehicleFormValues } from "./actions";
import * as actions from "./actions";

const {
  createOrganizationalUnitAction,
  createVehicleTypeAction,
  createVehicleAction,
  setOrganizationalUnitActiveAction,
  setVehicleTypeActiveAction,
  setVehicleActiveAction,
  updateOrganizationalUnitAction,
  updateVehicleTypeAction,
  updateVehicleAction,
} = actions;

const RTW: VehicleFormValues = {
  callSign: "Rotkreuz Musterstadt 83/1",
  vehicleType: "RTW",
  organizationalUnitId: null,
  defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
  composition: null,
  traccarDeviceId: null,
};
const OV = { name: "OV Musterstadt", kind: "ortsverein" } as const;
const GPS_RTW: TraccarDevice = {
  id: 7,
  name: "GPS RTW",
  status: "online",
  lastUpdate: null,
};
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.devices = async () => [GPS_RTW];
  await actAs("admin");
});

expectEveryActionRequiresLogin(actions, {
  leadOnly: [
    "createOrganizationalUnitAction",
    "updateOrganizationalUnitAction",
    "setOrganizationalUnitActiveAction",
    "createVehicleAction",
    "updateVehicleAction",
    "setVehicleActiveAction",
    "createVehicleTypeAction",
    "updateVehicleTypeAction",
    "setVehicleTypeActiveAction",
  ],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    createOrganizationalUnitAction: [
      rejects("a Gliederung of null", "Ungültige Gliederung.", () =>
        createOrganizationalUnitAction(null as Bad),
      ),
      rejects("an unknown kind", "Ungültige Art der Gliederung.", () =>
        createOrganizationalUnitAction({ name: "OV", kind: "zug" as Bad }),
      ),
    ],
    updateOrganizationalUnitAction: [
      rejects("a non-UUID id", INVALID_ID, () =>
        updateOrganizationalUnitAction(NOT_A_UUID, OV),
      ),
      rejects("an unknown id", "Gliederung nicht gefunden.", () =>
        updateOrganizationalUnitAction(UNKNOWN_ID, OV),
      ),
    ],
    setOrganizationalUnitActiveAction: [
      rejects("a non-UUID id", INVALID_ID, () =>
        setOrganizationalUnitActiveAction(NOT_A_UUID, false),
      ),
      rejects("a setting as text", "Ungültige Einstellung.", () =>
        setOrganizationalUnitActiveAction(UNKNOWN_ID, "nein" as Bad),
      ),
    ],
    createVehicleTypeAction: [
      rejects("a Fahrzeugart of null", "Ungültige Fahrzeugart.", () =>
        createVehicleTypeAction(null as Bad),
      ),
    ],
    updateVehicleTypeAction: [
      rejects("a non-UUID id", INVALID_ID, () =>
        updateVehicleTypeAction(NOT_A_UUID, { name: "RTW-I" }),
      ),
      rejects("an unknown id", "Fahrzeugart nicht gefunden.", () =>
        updateVehicleTypeAction(UNKNOWN_ID, { name: "RTW-I" }),
      ),
    ],
    setVehicleTypeActiveAction: [
      rejects("a non-UUID id", INVALID_ID, () =>
        setVehicleTypeActiveAction(NOT_A_UUID, false),
      ),
      rejects("a setting as text", "Ungültige Einstellung.", () =>
        setVehicleTypeActiveAction(UNKNOWN_ID, "nein" as Bad),
      ),
    ],
    createVehicleAction: [
      rejects("a Fahrzeug of null", "Ungültiges Fahrzeug.", () =>
        createVehicleAction(null as Bad),
      ),
      rejects("an unknown type", "Ungültiger Fahrzeugtyp.", () =>
        createVehicleAction({ ...RTW, vehicleType: "Panzer" as Bad }),
      ),
      rejects("a device id as text", "Ungültiges Traccar-Gerät.", () =>
        createVehicleAction({ ...RTW, traccarDeviceId: "7" as Bad }),
      ),
      rejects("an unknown device", "Traccar-Gerät nicht gefunden.", () =>
        createVehicleAction({ ...RTW, traccarDeviceId: 8 }),
      ),
    ],
    updateVehicleAction: [
      rejects("a non-UUID id", INVALID_ID, () =>
        updateVehicleAction(NOT_A_UUID, RTW),
      ),
      rejects("an unknown id", "Fahrzeug nicht gefunden.", () =>
        updateVehicleAction(UNKNOWN_ID, RTW),
      ),
    ],
    setVehicleActiveAction: [
      rejects("a non-UUID id", INVALID_ID, () =>
        setVehicleActiveAction(NOT_A_UUID, false),
      ),
      rejects("a setting of null", "Ungültige Einstellung.", () =>
        setVehicleActiveAction(UNKNOWN_ID, null as Bad),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("createVehicleAction", () => {
  it("links the Traccar device under the name Traccar gives it, recording who did it", async () => {
    state.token = await signInAs(db, "anna", "admin");

    expect(await createVehicleAction({ ...RTW, traccarDeviceId: 7 })).toEqual(
      {},
    );

    expect((await listVehicles(db))[0]).toMatchObject({
      traccarDeviceId: 7,
      traccarDeviceName: "GPS RTW",
    });
    expect((await listSystemLogEntries(db))[0].actor).toBe("anna");
  });

  it("says so when Traccar is not set up", async () => {
    state.devices = null;
    expect(await createVehicleAction({ ...RTW, traccarDeviceId: 7 })).toEqual({
      error: "Traccar ist nicht eingerichtet.",
    });
  });

  it("says so when Traccar cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.devices = async () => {
      throw new Error("weg");
    };
    expect(await createVehicleAction({ ...RTW, traccarDeviceId: 7 })).toEqual({
      error: "Traccar ist nicht erreichbar.",
    });
    expect(await listVehicles(db)).toEqual([]);
  });

  it("needs no Traccar for a Fahrzeug without device", async () => {
    state.devices = null;
    expect(await createVehicleAction(RTW)).toEqual({});
  });
});

describe("live to open Lageansichten", () => {
  it("tells every open Rahmeneinsatz that the Stammdaten changed, so new Fahrzeuge show without reload", async () => {
    const lageansicht = vi.fn();
    const unsubscribe = subscribeFrameOperation(UNKNOWN_ID, lageansicht);
    try {
      expect(await createVehicleAction(RTW)).toEqual({});
      expect(lageansicht).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });

  it("stays silent when the change is refused", async () => {
    const lageansicht = vi.fn();
    const unsubscribe = subscribeFrameOperation(UNKNOWN_ID, lageansicht);
    try {
      await createVehicleAction({ ...RTW, callSign: "" });
      expect(lageansicht).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });
});

describe("updateVehicleAction", () => {
  it("keeps the linked device without asking Traccar again", async () => {
    await createVehicleAction({ ...RTW, traccarDeviceId: 7 });
    const [vehicle] = await listVehicles(db);
    state.devices = null;

    expect(
      await updateVehicleAction(vehicle.id, {
        ...RTW,
        vehicleType: "KTW",
        traccarDeviceId: 7,
      }),
    ).toEqual({});

    expect((await listVehicles(db))[0]).toMatchObject({
      vehicleType: "KTW",
      traccarDeviceName: "GPS RTW",
    });
  });
});

describe("setVehicleActiveAction", () => {
  it("deactivates a Fahrzeug", async () => {
    await createVehicleAction(RTW);
    const [vehicle] = await listVehicles(db);
    expect(await setVehicleActiveAction(vehicle.id, false)).toEqual({});
    expect((await listVehicles(db))[0].active).toBe(false);
  });
});

describe("Gliederungen", () => {
  it("creates, renames and deactivates one", async () => {
    expect(await createOrganizationalUnitAction(OV)).toEqual({});
    const [unit] = await listOrganizationalUnits(db);
    expect(
      await updateOrganizationalUnitAction(unit.id, { ...OV, name: "OV Nord" }),
    ).toEqual({});
    expect(await setOrganizationalUnitActiveAction(unit.id, false)).toEqual({});
    expect(await listOrganizationalUnits(db)).toMatchObject([
      { name: "OV Nord", active: false },
    ]);
  });
});

describe("Fahrzeugarten", () => {
  it("creates, renames and deactivates one", async () => {
    expect(await createVehicleTypeAction({ name: "RTW-I" })).toEqual({});
    const created = (await listVehicleTypes(db)).find(
      (t) => t.name === "RTW-I",
    );
    if (!created) throw new Error("nicht angelegt");
    expect(
      await updateVehicleTypeAction(created.id, { name: "RTW-Intensiv" }),
    ).toEqual({});
    expect(await setVehicleTypeActiveAction(created.id, false)).toEqual({});
    expect(
      (await listVehicleTypes(db)).find((t) => t.id === created.id),
    ).toMatchObject({ name: "RTW-Intensiv", active: false });
  });

  it("answers a refusal as a message", async () => {
    expect(await createVehicleTypeAction({ name: "rtw" })).toEqual({
      error: "Die Fahrzeugart „rtw“ gibt es schon.",
    });
  });
});
