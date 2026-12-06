import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  cookies: new Map<string, string>(),
  headers: {} as Record<string, string>,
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
  headers: async () => new Headers(state.headers),
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
  }),
}));

import type { ComponentProps, ReactElement } from "react";
import type { DeviceHome } from "@/patient-records/DeviceHome";
import { LockScreen } from "@/patient-records/DevicePages";
import type { DeviceShell } from "@/patient-records/DeviceShell";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { announceRecord } from "@/server/patient-records/announcements";
import { saveFramePatientSettings } from "@/server/patient-records/frame-settings";
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { createRecord } from "@/server/patient-records/records";
import {
  assignVehicle,
  deployForeignVehicleDirect,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { expectPageRequiresPatientDevice } from "@/test/page-checks";
import {
  aUhs,
  PATIENT_COOKIE,
  signInHelperDevice,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import type { UhsBoard } from "@/uhs/UhsBoard";
import Page from "./page";

const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.cookies.clear();
  state.headers = {};
});

expectPageRequiresPatientDevice(Page, {
  signOut: async () => {
    state.cookies.clear();
    state.cookies.set("einsatz_session", await signIn(db(), "fuehrung"));
  },
});

type Shell = ReactElement<
  ComponentProps<typeof DeviceShell> & {
    children: ReactElement<ComponentProps<typeof DeviceHome>>;
  }
>;

describe("PatientenPage", () => {
  it("counts opening the page as use of the device, but not the automatic reload", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    state.cookies.set(PATIENT_COOKIE, await signInHelperDevice(db(), op.id));
    const lastUsedHoursAgo = async () => {
      const { rows } = await db().query<{ hours: number }>(
        "SELECT round(extract(epoch FROM now() - last_used_at) / 3600)::int AS hours FROM patient_devices",
      );
      return rows[0].hours;
    };
    await db().query(
      "UPDATE patient_devices SET last_used_at = now() - interval '2 hours'",
    );

    await Page();
    expect(await lastUsedHoursAgo()).toBe(2);

    state.headers = { "sec-fetch-mode": "navigate" };
    await Page();
    expect(await lastUsedHoursAgo()).toBe(0);
  });

  it("shows only the lock screen on a locked UHS-Gerät", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    state.cookies.set(
      PATIENT_COOKIE,
      await signInUhsDevice(db(), stationId, null),
    );

    const shown = (await Page()) as ReactElement<{ deviceLabel: string }>;

    expect(shown.type).toBe(LockScreen);
    expect(shown.props.deviceLabel).toBe("UHS 1 · UHS-Gerät 1");
  });

  it("shows an unlocked UHS-Gerät its records, the open Einsätze with number and Stichwort and the helper QR code", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer gestürzt, Herr Maier",
      keyword: "RD 1",
      actor: "anna",
    });
    const token = await signInUhsDevice(db(), stationId);
    state.cookies.set(PATIENT_COOKIE, token);
    const device = await findPatientDevice(db(), token);
    if (!device) throw new Error("kein Gerät");
    await createRecord(testPatientContext(db(), state.keys as never), device, {
      kind: "patientenprotokoll",
    });

    const shell = (await Page()) as Shell;

    expect(shell.props).toMatchObject({
      deviceLabel: "UHS 1 · UHS-Gerät 1",
      operator: "Anna",
      frameOperationName: "Stadtlauf",
      locks: true,
    });
    const home = shell.props.children.props;
    expect(home.records).toMatchObject([
      { number: 1, kindLabel: "Patientenprotokoll", status: "offen" },
    ]);
    expect(home.incidents).toEqual([
      { id: expect.any(String), label: "E 1 RD 1", address: null },
    ]);
    expect(home.onCreateHelperCode).toBeDefined();
  });

  it("shows an unlocked UHS-Gerät the Belegungstafel of its UHS with the record in the entrance", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    await aUhs(db(), op.id, "UHS 2");
    const token = await signInUhsDevice(db(), stationId);
    state.cookies.set(PATIENT_COOKIE, token);
    const device = await findPatientDevice(db(), token);
    if (!device) throw new Error("kein Gerät");
    await createRecord(testPatientContext(db(), state.keys as never), device, {
      kind: "patientenprotokoll",
    });

    const home = ((await Page()) as Shell).props.children.props;

    expect(home.board?.numbers).toEqual([1]);
    const board = home.board?.node as ReactElement<
      ComponentProps<typeof UhsBoard>
    >;
    expect(board.props.sections.map((s) => s.name)).toEqual([
      "Sichtung",
      "Behandlung liegend",
      "Behandlung sitzend",
      "Beobachtung",
      "Abtransport",
    ]);
    expect(board.props.records).toMatchObject([
      { number: 1, sectionId: null, kindLabel: "Patientenprotokoll" },
    ]);
    expect(board.props.onPlace).toBeDefined();
    expect(board.props.manage).toBeDefined();
    expect(board.props.announced).toEqual([]);
  });

  it("shows a UHS-Gerät the patients announced at its UHS, not at another", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const other = await aUhs(db(), op.id, "UHS 2");
    const helper = await findPatientDevice(
      db(),
      await signInHelperDevice(db(), op.id),
    );
    if (!helper) throw new Error("kein Gerät");
    const ctx = testPatientContext(db(), state.keys as never);
    for (const target of [stationId, other]) {
      const { id } = await createRecord(ctx, helper, {
        kind: "einfaches-ereignis",
      });
      await announceRecord(ctx, helper, id, { stationId: target });
    }
    state.cookies.set(PATIENT_COOKIE, await signInUhsDevice(db(), stationId));

    const home = ((await Page()) as Shell).props.children.props;
    const board = home.board?.node as ReactElement<
      ComponentProps<typeof UhsBoard>
    >;

    expect(board.props.announced).toMatchObject([{ label: "P 1" }]);
  });

  it("shows a UHS-Gerät an Einsatz handed over to its UHS, to mark as done", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });
    await closeIncident(db(), {
      id: incident.id,
      actor: "chef",
      handOverTo: stationId,
    });
    state.cookies.set(PATIENT_COOKIE, await signInUhsDevice(db(), stationId));

    const home = ((await Page()) as Shell).props.children.props;
    const board = home.board?.node as ReactElement<
      ComponentProps<typeof UhsBoard>
    >;

    expect(board.props.announced).toMatchObject([
      { label: "E 1", detail: "Läufer km 23", incident: true },
    ]);
    expect(board.props.onFinishHandover).toBeDefined();
  });

  it("shows a Helfergerät no lock and no helper QR code", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    state.cookies.set(PATIENT_COOKIE, await signInHelperDevice(db(), op.id));

    const shell = (await Page()) as Shell;

    expect(shell.props).toMatchObject({
      deviceLabel: "Helfer 1 · Max Muster",
      locks: false,
    });
    expect(shell.props.children.props.onCreateHelperCode).toBeUndefined();
    expect(shell.props.children.props.board).toBeUndefined();
  });

  it("shows a Helfergerät on a vehicle only the Einsatz its vehicle is alarmed to", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const rtw = await deployForeignVehicleDirect(db(), {
      frameOperationId: op.id,
      vehicle: {
        callSign: "RTW 1/83-1",
        vehicleType: "RTW",
        crew: { leaders: 0, subLeaders: 1, crew: 1 },
      },
      actor: "anna",
    });
    await createIncident(db(), {
      frameOperationId: op.id,
      title: "Anderer Einsatz",
      actor: "anna",
    });
    const alarm = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer gestürzt",
      keyword: "RD 1",
      address: "Hauptstraße 3",
      actor: "anna",
    });
    state.cookies.set(
      PATIENT_COOKIE,
      await signInHelperDevice(db(), op.id, rtw.id),
    );

    let home = ((await Page()) as Shell).props.children.props;
    expect(home.vehicleCallSign).toBe("RTW 1/83-1");
    expect(home.incidents).toEqual([]);

    await assignVehicle(db(), {
      id: rtw.id,
      incidentId: alarm.id,
      actor: "anna",
    });
    home = ((await Page()) as Shell).props.children.props;
    expect(home.incidents).toEqual([
      { id: alarm.id, label: "E 2 RD 1", address: "Hauptstraße 3" },
    ]);
  });

  it("offers only the Protokollarten the Rahmeneinsatz has switched on", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    await saveFramePatientSettings(db(), {
      frameOperationId: op.id,
      settings: { disabledKinds: ["verzichtserklaerung"], extraFields: [] },
      actor: "chef",
    });
    state.cookies.set(PATIENT_COOKIE, await signInHelperDevice(db(), op.id));

    const shell = (await Page()) as Shell;

    expect(shell.props.children.props.kinds).toEqual([
      "einfaches-ereignis",
      "kleines-protokoll",
      "patientenprotokoll",
    ]);
  });
});
