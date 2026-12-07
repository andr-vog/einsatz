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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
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
import {
  findPatientDevice,
  setDevicePin,
  tabletPatientDevice,
  unlockTablet,
} from "@/server/patient-records/patient-devices";
import { createRecord } from "@/server/patient-records/records";
import { freshDb } from "@/test/db";
import { expectPageRequiresPatientDevice } from "@/test/page-checks";
import {
  aHelperDevice,
  aUhs,
  aUhsAccount,
  aUhsTablet,
  PATIENT_COOKIE,
  SESSION_COOKIE,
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
    const stationId = await aUhs(db(), op.id);
    state.cookies.set(PATIENT_COOKIE, await signInUhsDevice(db(), stationId));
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

  it("shows a UHS-Tablet (Funktionskonto) the lock screen with the people of its UHS", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    await aUhsAccount(db(), op.id, stationId, { name: "Ute Leitung" });
    const tablet = await aUhsTablet(db(), op.id, stationId, "UHS-Tablet-1");
    state.cookies.set(SESSION_COOKIE, tablet.token);

    const shown = (await Page()) as ReactElement<
      ComponentProps<typeof LockScreen>
    >;

    expect(shown.type).toBe(LockScreen);
    expect(shown.props.deviceLabel).toBe("UHS 1 · UHS-Tablet-1");
    expect(shown.props.operators).toEqual([
      { userId: expect.any(String), name: "Ute Leitung", hasPin: false },
    ]);
  });

  it("sends a Funktionskonto without a UHS to its device page", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    state.cookies.set(
      SESSION_COOKIE,
      (await aUhsTablet(db(), op.id, null)).token,
    );
    await expect(Page()).rejects.toMatchObject({ redirectTo: "/geraet" });
  });

  it("shows an unlocked UHS-Tablet its board under the name of its operator, without signing out", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const ute = await aUhsAccount(db(), op.id, stationId, {
      name: "Ute Leitung",
      lead: true,
    });
    await setDevicePin(db(), ute.userId, "2468");
    const tablet = await aUhsTablet(db(), op.id, stationId, "UHS-Tablet-1");
    const device = await tabletPatientDevice(db(), tablet.userId);
    await unlockTablet(db(), {
      device: device as NonNullable<typeof device>,
      userId: ute.userId,
      pin: "2468",
    });
    state.cookies.set(SESSION_COOKIE, tablet.token);

    const shell = (await Page()) as Shell;

    expect(shell.props.operator).toBe("Ute Leitung");
    expect(shell.props.locks).toBe(true);
    expect(shell.props.children.props.onSignOut).toBeUndefined();
    expect(shell.props.children.props.board).toBeDefined();
  });

  it("shows an unlocked UHS-Gerät its records, the open Einsätze with number and Stichwort", async () => {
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
    expect(home.onSignOut).toBeDefined();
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

  it("shows a UHS-Helfer with account the Belegungstafel without lock and without managing sections", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const { token } = await aUhsAccount(db(), op.id, stationId);
    state.cookies.set(SESSION_COOKIE, token);

    const shell = (await Page()) as Shell;

    expect(shell.props).toMatchObject({
      deviceLabel: "UHS 1 · Max Muster",
      locks: false,
    });
    const home = shell.props.children.props;
    expect(home.accountHome).toBe(true);
    expect(home.onSignOut).toBeUndefined();
    const board = home.board?.node as ReactElement<
      ComponentProps<typeof UhsBoard>
    >;
    expect(board.props.onPlace).toBeDefined();
    expect(board.props.manage).toBeUndefined();
  });

  it("lets the UHS-Leitung manage sections only after the second factor", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const plain = await aUhsAccount(db(), op.id, stationId, { lead: true });
    state.cookies.set(SESSION_COOKIE, plain.token);
    await expect(Page()).rejects.toMatchObject({ redirectTo: "/h" });

    const strong = await aUhsAccount(db(), op.id, stationId, {
      lead: true,
      secondFactor: true,
      name: "Uwe Leitung",
    });
    state.cookies.set(SESSION_COOKIE, strong.token);
    const home = ((await Page()) as Shell).props.children.props;
    const board = home.board?.node as ReactElement<
      ComponentProps<typeof UhsBoard>
    >;
    expect(board.props.manage).toBeDefined();
  });

  it("shows a UHS-Gerät the patients announced at its UHS, not at another", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const other = await aUhs(db(), op.id, "UHS 2");
    const helper = await aHelperDevice(db(), op.id);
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

  it("sends a helper on a vehicle to „Mein Dienst“, where they record patients", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    state.cookies.set(SESSION_COOKIE, await signInHelperDevice(db(), op.id));

    await expect(Page()).rejects.toMatchObject({ redirectTo: "/h" });
  });

  it("offers only the Protokollarten the Rahmeneinsatz has switched on", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    await saveFramePatientSettings(db(), {
      frameOperationId: op.id,
      settings: { disabledKinds: ["verzichtserklaerung"], extraFields: [] },
      actor: "chef",
    });
    const stationId = await aUhs(db(), op.id);
    state.cookies.set(PATIENT_COOKIE, await signInUhsDevice(db(), stationId));

    const shell = (await Page()) as Shell;

    expect(shell.props.children.props.kinds).toEqual([
      "einfaches-ereignis",
      "kleines-protokoll",
      "patientenprotokoll",
    ]);
  });
});
