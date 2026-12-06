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

import { assignMember } from "@/server/auth/frame-operation-members";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createIncident } from "@/server/incidents/incidents";
import { createSingleIncident } from "@/server/incidents/single-incident";
import { listEntries } from "@/server/journal/journal";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { createVehicle } from "@/server/masterdata/vehicles";
import {
  deployVehicle,
  listFrameOperationVehicles,
} from "@/server/vehicles/frame-operation-vehicles";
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
  addVehicleToSingleIncidentAction,
  removeVehicleFromSingleIncidentAction,
  assignVehicleAction,
  createVehicleSymbolAction,
  deployForeignVehicleAction,
  deployVehicleAction,
  linkVehicleSymbolAction,
  releaseVehicleAction,
  requestSpeechAction,
  returnVehicleToPoolAction,
  setVehicleCrewAction,
  setVehicleStatusAction,
  crewFromAssignmentsAction,
} = actions;

const FOREIGN = {
  callSign: "Florian Remseck 1/83-1",
  vehicleType: "HLF",
  organizationalUnitName: "FF Remseck",
  composition: null,
  crew: { leaders: 1, subLeaders: 1, crew: 7 },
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

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "deployVehicleAction",
    "deployForeignVehicleAction",
    "releaseVehicleAction",
    "addVehicleToSingleIncidentAction",
    "removeVehicleFromSingleIncidentAction",
  ],
});

expectBadCallsRejected(
  actions,
  {
    deployVehicleAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, (f) =>
        deployVehicleAction(NOT_A_UUID, f.vehicleId),
      ),
      rejects("a non-UUID Fahrzeug-ID", INVALID_ID, (f) =>
        deployVehicleAction(f.frameOperationId, NOT_A_UUID),
      ),
      rejects(
        "an unknown Fahrzeug",
        "Fahrzeug nicht gefunden oder deaktiviert.",
        (f) =>
          deployVehicleAction(
            f.frameOperationId,
            "00000000-0000-0000-0000-000000000099",
          ),
      ),
    ],
    deployForeignVehicleAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        deployForeignVehicleAction(NOT_A_UUID, FOREIGN),
      ),
      rejects("no Funkrufname", "Der Funkrufname fehlt.", (f) =>
        deployForeignVehicleAction(f.frameOperationId, {
          ...FOREIGN,
          callSign: " ",
        }),
      ),
      rejects("no Fahrzeugart", "Die Fahrzeugart fehlt.", (f) =>
        deployForeignVehicleAction(f.frameOperationId, {
          ...FOREIGN,
          vehicleType: "",
        }),
      ),
      rejects("no vehicle at all", "Ungültiges Fremdfahrzeug.", (f) =>
        deployForeignVehicleAction(f.frameOperationId, null as never),
      ),
      rejects(
        "a bad Besatzung",
        "Die Besatzung muss aus ganzen Zahlen von 0 bis 99 bestehen.",
        (f) =>
          deployForeignVehicleAction(f.frameOperationId, {
            ...FOREIGN,
            crew: "1/1/7" as never,
          }),
      ),
      rejects("a bad Zeichen", "Ungültige Zeichen-Komposition.", (f) =>
        deployForeignVehicleAction(f.frameOperationId, {
          ...FOREIGN,
          composition: { unbekannt: "x" } as never,
        }),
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
            (f) => setVehicleStatusAction(f.frameOperationVehicleId, status),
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
          (f) => requestSpeechAction(f.frameOperationVehicleId, request),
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
          (f) => setVehicleCrewAction(f.frameOperationVehicleId, crew as never),
        ),
      ),
    ],
    crewFromAssignmentsAction: [
      rejects("a non-UUID ID", INVALID_ID, () =>
        crewFromAssignmentsAction(NOT_A_UUID),
      ),
    ],
    linkVehicleSymbolAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", (f) =>
        linkVehicleSymbolAction(NOT_A_UUID, f.symbolId),
      ),
      rejects("a non-UUID Kartenzeichen-ID", INVALID_ID, (f) =>
        linkVehicleSymbolAction(f.frameOperationVehicleId, NOT_A_UUID),
      ),
      rejects(
        "an unknown Kartenzeichen",
        "Kartenzeichen nicht gefunden.",
        (f) =>
          linkVehicleSymbolAction(
            f.frameOperationVehicleId,
            "00000000-0000-0000-0000-000000000099",
          ),
      ),
      rejects(
        "unlinking without a link",
        "Das Fahrzeug ist mit keinem Kartenzeichen verknüpft.",
        (f) => linkVehicleSymbolAction(f.frameOperationVehicleId, null),
      ),
    ],
    createVehicleSymbolAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        createVehicleSymbolAction(NOT_A_UUID, 50, 8),
      ),
      rejects("a latitude of 91", "Ungültige Koordinaten.", (f) =>
        createVehicleSymbolAction(f.frameOperationVehicleId, 91, 8),
      ),
      rejects("a longitude as text", "Ungültige Koordinaten.", (f) =>
        createVehicleSymbolAction(f.frameOperationVehicleId, 50, "8" as never),
      ),
    ],
    assignVehicleAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", (f) =>
        assignVehicleAction(NOT_A_UUID, f.incidentId),
      ),
      rejects("a non-UUID Einsatz-ID", INVALID_ID, (f) =>
        assignVehicleAction(f.frameOperationVehicleId, NOT_A_UUID),
      ),
      rejects("an unknown Einsatz", "Einsatz nicht gefunden.", (f) =>
        assignVehicleAction(
          f.frameOperationVehicleId,
          "00000000-0000-0000-0000-000000000099",
        ),
      ),
    ],
    returnVehicleToPoolAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        returnVehicleToPoolAction(NOT_A_UUID),
      ),
      rejects(
        "a vehicle in the pool",
        "Das Fahrzeug ist keinem Einsatz zugewiesen.",
        (f) => returnVehicleToPoolAction(f.frameOperationVehicleId),
      ),
    ],
    addVehicleToSingleIncidentAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, (f) =>
        addVehicleToSingleIncidentAction(NOT_A_UUID, f.vehicleId),
      ),
      rejects("a Rahmeneinsatz", "Nur in einem Einzeleinsatz.", (f) =>
        addVehicleToSingleIncidentAction(f.frameOperationId, f.vehicleId),
      ),
    ],
    removeVehicleFromSingleIncidentAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        removeVehicleFromSingleIncidentAction(NOT_A_UUID),
      ),
      rejects(
        "a vehicle of a Rahmeneinsatz",
        "Nur in einem Einzeleinsatz.",
        (f) => removeVehicleFromSingleIncidentAction(f.frameOperationVehicleId),
      ),
    ],
    acknowledgeSpeechRequestAction: [
      rejects("a non-UUID ID", "Das Fahrzeug ist nicht eingesetzt.", () =>
        acknowledgeSpeechRequestAction(NOT_A_UUID),
      ),
      rejects(
        "a vehicle without Sprechwunsch",
        "Es gibt keinen offenen Sprechwunsch.",
        (f) => acknowledgeSpeechRequestAction(f.frameOperationVehicleId),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    deployVehicleAction: "takes the Rahmeneinsatz-ID and Stammdaten",
    deployForeignVehicleAction: "takes only the Rahmeneinsatz-ID",
    releaseVehicleAction: "takes no Rahmeneinsatz-ID",
    setVehicleStatusAction: "takes no Rahmeneinsatz-ID",
    requestSpeechAction: "takes no Rahmeneinsatz-ID",
    acknowledgeSpeechRequestAction: "takes no Rahmeneinsatz-ID",
    setVehicleCrewAction: "takes no Rahmeneinsatz-ID",
    crewFromAssignmentsAction: "takes no Rahmeneinsatz-ID",
    linkVehicleSymbolAction: "takes no Rahmeneinsatz-ID",
    createVehicleSymbolAction: "takes no Rahmeneinsatz-ID",
    assignVehicleAction: "takes no Rahmeneinsatz-ID",
    returnVehicleToPoolAction: "takes no Rahmeneinsatz-ID",
    addVehicleToSingleIncidentAction:
      "takes the Rahmeneinsatz-ID and Stammdaten",
    removeVehicleFromSingleIncidentAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("vehicle actions", () => {
  it("deploys a Fremdfahrzeug in the name of the logged-in user and tells the open views", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });

    const { events } = await liveEventsFor(op.id, async () => {
      expect(await deployForeignVehicleAction(op.id, FOREIGN)).toEqual({});
    });

    expect(events).toBe(1);
    expect(await listFrameOperationVehicles(db(), op.id)).toMatchObject([
      { vehicleId: null, callSign: "Florian Remseck 1/83-1" },
    ]);
    expect(
      (await listEntries(db(), op.id))
        .filter((e) => e.type.startsWith("fahrzeug"))
        .map((e) => [e.text, e.author]),
    ).toEqual([
      [
        "Florian Remseck 1/83-1 (HLF, FF Remseck) als Fremdfahrzeug eingesetzt",
        "anna",
      ],
    ]);
  });

  it("deploys and releases a vehicle in the name of the logged-in user and tells the open views", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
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
    const [deployed] = await listFrameOperationVehicles(db(), op.id);
    expect(await releaseVehicleAction(deployed.id)).toEqual({});

    expect(await listFrameOperationVehicles(db(), op.id)).toEqual([]);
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
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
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

  it("lets Mitarbeit change status and Sprechwunsch only in its own Rahmeneinsatz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const other = await insertFrameOperation(db(), {
      name: "B",
      description: null,
    });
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
      frameOperationId: other.id,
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
      () => createVehicleSymbolAction(deployed.id, 50, 8),
      () => linkVehicleSymbolAction(deployed.id, null),
      () =>
        setVehicleCrewAction(deployed.id, {
          leaders: 1,
          subLeaders: 1,
          crew: 2,
        }),
      () => crewFromAssignmentsAction(deployed.id),
    ]) {
      await expect(call()).rejects.toMatchObject({
        redirectTo: "/uebersicht",
      });
    }
    expect((await listFrameOperationVehicles(db(), other.id))[0].status).toBe(
      2,
    );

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
    // Status und Sprechwunsch eines Fahrzeugs im Pool stehen nur im
    // technischen Protokoll, die Besatzung auch im ETB.
    expect(
      (await listEntries(db(), other.id))
        .filter((e) => e.author === "carla")
        .map((e) => e.type),
    ).toEqual(["besatzung-geändert"]);
    expect(
      (await listLogEntries(db(), other.id))
        .filter((e) => e.actor === "carla")
        .map((e) => e.kind),
    ).toEqual([
      "fahrzeugstatus",
      "sprechwunsch",
      "sprechwunsch-quittiert",
      "besatzung-geändert",
    ]);
  });

  it("refuses to link a Kartenzeichen of another Rahmeneinsatz, whoever asks", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const other = await insertFrameOperation(db(), {
      name: "B",
      description: null,
    });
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
      frameOperationId: op.id,
      vehicleId: vehicle.id,
      actor: "anna",
    });
    const foreign = await createMapSymbol(db(), {
      frameOperationId: other.id,
      composition: {},
      lat: 50,
      lng: 8,
    });
    expect(await linkVehicleSymbolAction(deployed.id, foreign.id)).toEqual({
      error: "Kartenzeichen nicht gefunden.",
    });
    expect(await createVehicleSymbolAction(deployed.id, 50, 8)).toEqual({});
    expect(
      (await listFrameOperationVehicles(db(), op.id))[0].mapSymbolId,
    ).not.toBe(foreign.id);
  });

  it("assigns, moves and returns a vehicle in the name of Mitarbeit, but not to an Einsatz of another Rahmeneinsatz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const other = await insertFrameOperation(db(), {
      name: "B",
      description: null,
    });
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
      frameOperationId: op.id,
      vehicleId: vehicle.id,
      actor: "anna",
    });
    const first = await createIncident(db(), {
      frameOperationId: op.id,
      title: "A",
      actor: "anna",
    });
    const second = await createIncident(db(), {
      frameOperationId: op.id,
      title: "B",
      actor: "anna",
    });
    const foreign = await createIncident(db(), {
      frameOperationId: other.id,
      title: "F",
      actor: "anna",
    });
    state.token = await signInAs(db(), "carla", "mitarbeit");
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignMember(db(), op.id, carla.id, "anna");

    expect(await assignVehicleAction(deployed.id, foreign.id)).toEqual({
      error: "Einsatz nicht gefunden.",
    });
    expect(await assignVehicleAction(deployed.id, first.id)).toEqual({});
    expect(await assignVehicleAction(deployed.id, second.id)).toEqual({});
    expect((await listFrameOperationVehicles(db(), op.id))[0].incidentId).toBe(
      second.id,
    );
    expect(await returnVehicleToPoolAction(deployed.id)).toEqual({});
    expect(
      (await listLogEntries(db(), op.id))
        .filter((e) => e.actor === "carla")
        .map((e) => e.kind),
    ).toEqual([
      "fahrzeug-zugewiesen",
      "fahrzeug-zurück-im-pool",
      "fahrzeug-zugewiesen",
      "fahrzeug-zurück-im-pool",
    ]);
  });
});

describe("vehicles of an Einzeleinsatz", () => {
  it("are added to E 1 and removed again in the name of the logged-in user", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const { frameOperationId, incidentId } = await createSingleIncident(db(), {
      title: "Brand",
      actor: "chef",
    });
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

    expect(
      await addVehicleToSingleIncidentAction(frameOperationId, vehicle.id),
    ).toEqual({});
    const [added] = await listFrameOperationVehicles(db(), frameOperationId);
    expect(added).toMatchObject({ incidentId });

    expect(await removeVehicleFromSingleIncidentAction(added.id)).toEqual({});
    expect(await listFrameOperationVehicles(db(), frameOperationId)).toEqual(
      [],
    );
    expect(
      (await listEntries(db(), frameOperationId)).map((e) => e.author),
    ).toEqual(["chef", "anna", "anna"]);
  });
});
