import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => true,
}));
vi.mock("@/server/patient-records/key-store", async (original) => ({
  ...(await original<object>()),
  patientKeyStore: () => state.keys,
}));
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

import { addQueuedEntryAction } from "@/app/rahmeneinsaetze/[id]/journal-actions";
import { DeviceHome, type DeviceHomeProps } from "@/patient-records/DeviceHome";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { assign } from "@/server/helfer/assignments";
import {
  createRegistrationCode,
  markPresent,
} from "@/server/helfer/registration";
import { createIncident } from "@/server/incidents/incidents";
import { setDevicePin } from "@/server/patient-records/patient-devices";
import { assignVehicle } from "@/server/vehicles/frame-operation-vehicles";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageForMyService } from "@/test/page-checks";
import {
  aHelperAccount,
  aUhs,
  aUhsAccount,
  aUhsTablet,
  testKeyStore,
} from "@/test/patient-device";
import { signInAs } from "@/test/sign-in";
import type { MyServiceProps } from "./MyService";
import MyServicePage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : await signInAs(db, `u-${caller}`, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.keys = testKeyStore();
});

expectPageForMyService(MyServicePage, { actAs });

describe("Mein Dienst", () => {
  it("shows the name and where the Helfer is present", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { code } = await createRegistrationCode(db, op.id, "chef");
    await actAs("helfer");
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE username = 'u-helfer'",
    );
    await markPresent(db, code, {
      id: rows[0].id,
      username: "u-helfer",
      role: "helfer",
    });

    const page = (await MyServicePage()) as ReactElement<MyServiceProps>;
    expect(page.props).toMatchObject({
      displayName: "Hanna Helfer",
      username: "u-helfer",
      entries: [
        {
          frameOperationId: op.id,
          frameOperationName: "Stadtlauf",
          assignment: null,
        },
      ],
    });
    expect(page.props.patients).toBeUndefined();
    // Offline geschriebene ETB-Einträge gehen auch von hier nach, unter dem
    // Namen, unter dem die Lageansicht sie abgelegt hat.
    expect(page.props.offlineJournal?.author).toBe("Hanna Helfer");
    expect(page.props.offlineJournal?.send).toBe(addQueuedEntryAction);
  });

  it("shows Führung its Einteilung and the Benachrichtigungen, without recording patients here", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { vehicleId } = await aHelperAccount(db, op.id);
    await actAs("fuehrung");
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE username = 'u-fuehrung'",
    );
    await assign(
      db,
      op.id,
      {
        userId: rows[0].id,
        target: { place: "fahrzeug", vehicleId },
        function: "fahrzeugfuehrer",
      },
      "chef",
    );

    const page = (await MyServicePage()) as ReactElement<MyServiceProps>;

    expect(page.props).toMatchObject({
      displayName: "u-fuehrung",
      backToLead: true,
      entries: [{ assignment: { place: "fahrzeug" } }],
      push: { publicKey: expect.stringMatching(/^[A-Za-z0-9_-]{87}$/) },
    });
    expect(page.props.patients).toBeUndefined();
  });

  it("lets a helper on a vehicle record patients for the Einsatz the vehicle is alarmed to", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { token, vehicleId } = await aHelperAccount(db, op.id);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer gestürzt, Herr Maier",
      keyword: "RD 1",
      address: "Hauptstraße 3",
      actor: "anna",
    });
    await assignVehicle(db, {
      id: vehicleId,
      incidentId: incident.id,
      actor: "anna",
    });
    state.token = token;

    const page = (await MyServicePage()) as ReactElement<MyServiceProps>;

    expect(page.props.entries).toMatchObject([
      { assignment: { place: "fahrzeug", functionLabel: "Helfer" } },
    ]);
    const home = page.props.patients?.node as ReactElement<DeviceHomeProps>;
    expect(page.props.patients?.frameOperationId).toBe(op.id);
    expect(home.type).toBe(DeviceHome);
    expect(home.props).toMatchObject({
      kind: "helfer",
      vehicleCallSign: expect.stringMatching(/^RTW /),
      incidents: [
        { id: incident.id, label: "E 1 RD 1", address: "Hauptstraße 3" },
      ],
      records: [],
    });
  });

  it("opens the Belegungstafel to the UHS-Leitung only after the second factor", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const stationId = await aUhs(db, op.id);
    const plain = await aUhsAccount(db, op.id, stationId, { lead: true });
    state.token = plain.token;

    let page = (await MyServicePage()) as ReactElement<MyServiceProps>;
    expect(page.props.uhs).toEqual({
      frameOperationId: op.id,
      open: false,
      needsTabletPin: false,
    });
    expect(page.props.patients).toBeUndefined();
    expect(page.props.stepUp.hasTotp).toBe(false);

    const strong = await aUhsAccount(db, op.id, stationId, {
      lead: true,
      secondFactor: true,
      name: "Uwe Leitung",
    });
    state.token = strong.token;
    page = (await MyServicePage()) as ReactElement<MyServiceProps>;
    expect(page.props.uhs).toMatchObject({ open: true });
  });

  it("asks for a Tablet-PIN while a UHS-Tablet works in the UHS, until one is set", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const stationId = await aUhs(db, op.id);
    const me = await aUhsAccount(db, op.id, stationId);
    state.token = me.token;
    await aUhsTablet(db, op.id, stationId);

    let page = (await MyServicePage()) as ReactElement<MyServiceProps>;
    expect(page.props.uhs?.needsTabletPin).toBe(true);

    await setDevicePin(db, me.userId, "2468");
    page = (await MyServicePage()) as ReactElement<MyServiceProps>;
    expect(page.props.uhs?.needsTabletPin).toBe(false);
  });
});
