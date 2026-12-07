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

import type { ReactElement } from "react";
import { LockScreen } from "@/patient-records/DevicePages";
import { RecordEditor } from "@/patient-records/RecordEditor";
import { RecordView } from "@/patient-records/RecordView";
import type { RecordData } from "@/patient-records/record-data";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { announceRecord } from "@/server/patient-records/announcements";
import {
  accountPatientDevice,
  findPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { listRecordReads } from "@/server/patient-records/read-log";
import { closeRecord, createRecord } from "@/server/patient-records/records";
import { freshDb } from "@/test/db";
import { expectPageRequiresPatientDevice } from "@/test/page-checks";
import {
  aHelperAccount,
  aUhs,
  PATIENT_COOKIE,
  SESSION_COOKIE,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import { AnnouncePanel } from "@/uhs/AnnouncePanel";
import Page from "./page";

const db = () => state.db as Db;
const ctx = () => testPatientContext(db(), state.keys as never);
const params = (nr: string) => ({ params: Promise.resolve({ nr }) });

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.cookies.clear();
});

expectPageRequiresPatientDevice(Page, {
  signOut: async () => {
    state.cookies.clear();
    state.cookies.set("einsatz_session", await signIn(db(), "fuehrung"));
  },
  props: () => params("1"),
});

async function aUhsWithRecord({ locked = false } = {}) {
  const op = await createFrameOperation(db(), { name: "Stadtlauf" });
  const stationId = await aUhs(db(), op.id);
  await aUhs(db(), op.id, "UHS 2");
  const token = await signInUhsDevice(db(), stationId);
  const device = (await findPatientDevice(db(), token)) as PatientDevice;
  const { id } = await createRecord(ctx(), device, {
    kind: "einfaches-ereignis",
  });
  if (locked) {
    await db().query("UPDATE patient_devices SET unlocked_until = NULL");
  }
  state.cookies.set(PATIENT_COOKIE, token);
  return { device, id };
}

type Shown = ReactElement<{
  children: ReactElement<{
    data: RecordData;
    stations?: { name: string }[];
    children?: ReactElement;
    header?: ReactElement<{ current: unknown }> | false;
  }>;
  back?: { href: string; label: string };
}>;

describe("PatientenProtokollPage", () => {
  it("shows only the lock screen on a locked UHS-Gerät", async () => {
    await aUhsWithRecord({ locked: true });

    expect(((await Page(params("1"))) as ReactElement).type).toBe(LockScreen);
    expect(await listRecordReads(db(), await recordId())).toEqual([]);
  });

  it("shows the editor for an open record of the device, with the other UHS to hand over to, and logs the read", async () => {
    const { id } = await aUhsWithRecord();

    const shown = (await Page(params("1"))) as Shown;

    expect(shown.props.children.type).toBe(RecordEditor);
    expect(shown.props.back).toEqual({
      href: "/patienten",
      label: "Übersicht",
    });
    expect(shown.props.children.props.data).toMatchObject({
      number: 1,
      kindLabel: "Einfaches Ereignis",
    });
    expect(shown.props.children.props.stations?.map((s) => s.name)).toEqual([
      "UHS 2",
    ]);
    expect(await listRecordReads(db(), id)).toMatchObject([
      { reader: "UHS 1 · UHS-Gerät 1 · Anna", device: "UHS-Gerät 1" },
    ]);
  });

  it("offers a helper to announce its open record at a UHS, a UHS-Gerät not", async () => {
    await aUhsWithRecord();
    expect(
      ((await Page(params("1"))) as Shown).props.children.props.header,
    ).toBeFalsy();

    const op = await createFrameOperation(db(), { name: "Lauf" });
    const uhs = await aUhs(db(), op.id);
    const { token, userId } = await aHelperAccount(db(), op.id);
    const helper = (await accountPatientDevice(db(), userId)) as PatientDevice;
    const { id } = await createRecord(ctx(), helper, {
      kind: "einfaches-ereignis",
    });
    await announceRecord(ctx(), helper, id, { stationId: uhs, minutes: 5 });
    state.cookies.clear();
    state.cookies.set(SESSION_COOKIE, token);

    const header = ((await Page(params("1"))) as Shown).props.children.props
      .header;
    expect(header && header.type).toBe(AnnouncePanel);
    expect(header && header.props.current).toEqual({
      stationId: uhs,
      expectedAt: expect.any(String),
    });
  });

  it("shows a closed record read-only with the form for a Nachtrag", async () => {
    const { device, id } = await aUhsWithRecord();
    await closeRecord(ctx(), device, id, { closure: "ohne-patientenkontakt" });

    const shown = (await Page(params("1"))) as Shown;

    expect(shown.props.children.type).toBe(RecordView);
    expect(shown.props.children.props.children).toBeTruthy();
  });

  it("says that an unknown record is not there", async () => {
    await aUhsWithRecord();

    for (const nr of ["2", "abc"]) {
      const shown = (await Page(params(nr))) as Shown;
      expect(shown.props.children.type).not.toBe(RecordEditor);
      expect(shown.props.children.type).not.toBe(RecordView);
    }
  });
});

async function recordId(): Promise<string> {
  const { rows } = await db().query<{ id: string }>(
    "SELECT id FROM patient.records LIMIT 1",
  );
  return rows[0].id;
}
