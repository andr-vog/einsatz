import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import type { TraccarPosition } from "@/server/traccar/traccar-assignments";
import type { TraccarDevice } from "@/server/traccar/traccar-client";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  traccar: null as null | {
    client: { devices: () => Promise<TraccarDevice[]> };
    feed: { latest: (deviceId: number) => TraccarPosition | undefined };
  },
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
vi.mock("@/server/traccar/traccar", () => ({ traccar: () => state.traccar }));

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import {
  createMapSymbol,
  listMapSymbols,
} from "@/server/mapsymbols/map-symbols";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { type Bad, idCalls, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./traccar-actions";

const {
  assignTraccarDeviceAction,
  listTraccarDevicesAction,
  unassignTraccarDeviceAction,
} = actions;

const NOT_FOUND = "Kartenzeichen nicht gefunden.";
const GPS_RTW: TraccarDevice = {
  id: 7,
  name: "GPS RTW",
  status: "online",
  lastUpdate: new Date("2026-07-01T10:00:00Z"),
};

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
  state.traccar = {
    client: { devices: async () => [GPS_RTW] },
    feed: { latest: () => undefined },
  };
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "listTraccarDevicesAction",
    "assignTraccarDeviceAction",
    "unassignTraccarDeviceAction",
  ],
});

expectBadCallsRejected(
  actions,
  {
    listTraccarDevicesAction: "takes no input",
    assignTraccarDeviceAction: [
      ...idCalls("symbolId", (op, id) => assignTraccarDeviceAction(op, id, 7)),
      rejects("a device id as text", "Ungültiges Traccar-Gerät.", (f) =>
        assignTraccarDeviceAction(f.frameOperationId, f.symbolId, "7" as Bad),
      ),
      rejects("an unknown device", "Traccar-Gerät nicht gefunden.", (f) =>
        assignTraccarDeviceAction(f.frameOperationId, f.symbolId, 8),
      ),
    ],
    unassignTraccarDeviceAction: idCalls(
      "symbolId",
      unassignTraccarDeviceAction,
    ),
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    listTraccarDevicesAction: "takes no Rahmeneinsatz-ID",
    assignTraccarDeviceAction: {
      error: NOT_FOUND,
      call: (a, b) => assignTraccarDeviceAction(b, a.symbolId, 7),
    },
    unassignTraccarDeviceAction: {
      error: NOT_FOUND,
      call: (a, b) => unassignTraccarDeviceAction(b, a.symbolId),
    },
  },
  { db, actAs },
);

async function aSymbol() {
  const op = await insertFrameOperation(db(), {
    name: "Lage",
    description: null,
  });
  const symbol = await createMapSymbol(db(), {
    frameOperationId: op.id,
    composition: { grundzeichen: "kraftfahrzeug-landgebunden", text: "RTW 1" },
    lat: 1,
    lng: 2,
  });
  return { op, symbol };
}

describe("listTraccarDevicesAction", () => {
  it("lists the devices Traccar knows", async () => {
    await actAs("fuehrung");
    expect(await listTraccarDevicesAction()).toEqual({
      devices: [
        {
          id: 7,
          name: "GPS RTW",
          status: "online",
          lastUpdate: "2026-07-01T10:00:00.000Z",
        },
      ],
    });
  });

  it("says so when Traccar is not set up", async () => {
    await actAs("fuehrung");
    state.traccar = null;
    expect(await listTraccarDevicesAction()).toEqual({
      error: "Traccar ist nicht eingerichtet.",
    });
  });

  it("says so when Traccar cannot be reached", async () => {
    await actAs("fuehrung");
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.traccar = {
      client: {
        devices: async () => {
          throw new Error("weg");
        },
      },
      feed: { latest: () => undefined },
    };
    expect(await listTraccarDevicesAction()).toEqual({
      error: "Traccar ist nicht erreichbar.",
    });
  });
});

describe("assignTraccarDeviceAction", () => {
  it("assigns the device under its Traccar name and tells open clients", async () => {
    state.token = await signInAs(db(), "anna");
    const { op, symbol } = await aSymbol();

    const { result, events } = await liveEventsFor(op.id, () =>
      assignTraccarDeviceAction(op.id, symbol.id, 7),
    );

    expect(result).toEqual({});
    expect(events).toBe(1);
    const [entry] = await listLogEntries(db(), op.id);
    expect(entry).toMatchObject({
      actor: "anna",
      text: "Traccar-Gerät „GPS RTW“ (ID 7) dem Kartenzeichen „RTW 1“ zugeordnet",
    });
  });

  it("moves the Kartenzeichen to the device's last known position right away", async () => {
    await actAs("fuehrung");
    state.traccar = {
      client: { devices: async () => [GPS_RTW] },
      feed: {
        latest: (id) =>
          id === 7
            ? {
                deviceId: 7,
                lat: 53.5,
                lng: 10,
                fixTime: new Date("2026-07-01T10:00:00Z"),
              }
            : undefined,
      },
    };
    const { op, symbol } = await aSymbol();

    await assignTraccarDeviceAction(op.id, symbol.id, 7);

    const [moved] = await listMapSymbols(db(), op.id);
    expect(moved).toMatchObject({ lat: 53.5, positionSource: "traccar" });
  });

  it("refuses while Traccar is not set up", async () => {
    await actAs("fuehrung");
    state.traccar = null;
    const { op, symbol } = await aSymbol();
    expect(await assignTraccarDeviceAction(op.id, symbol.id, 7)).toEqual({
      error: "Traccar ist nicht eingerichtet.",
    });
  });
});

describe("unassignTraccarDeviceAction", () => {
  it("releases the device and tells open clients", async () => {
    state.token = await signInAs(db(), "anna");
    const { op, symbol } = await aSymbol();
    await assignTraccarDeviceAction(op.id, symbol.id, 7);

    const { result, events } = await liveEventsFor(op.id, () =>
      unassignTraccarDeviceAction(op.id, symbol.id),
    );

    expect(result).toEqual({});
    expect(events).toBe(1);
    const [released] = await listMapSymbols(db(), op.id);
    expect(released.traccarDeviceId).toBeNull();
  });
});
