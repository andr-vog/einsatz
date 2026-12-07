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
import { RecordView } from "@/patient-records/RecordView";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  accountPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { listRecordReads } from "@/server/patient-records/read-log";
import { createRecord } from "@/server/patient-records/records";
import { freshDb } from "@/test/db";
import { expectPageRequiresPatientDevice } from "@/test/page-checks";
import {
  aHelperAccount,
  SESSION_COOKIE,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import Page from "./page";

const db = () => state.db as Db;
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

describe("PatientenUebergabePage", () => {
  it("shows the Übergabe-Ansicht of a record of the device and logs the read", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const { token, userId } = await aHelperAccount(db(), op.id);
    const device = (await accountPatientDevice(db(), userId)) as PatientDevice;
    const { id } = await createRecord(
      testPatientContext(db(), state.keys as never),
      device,
      { kind: "patientenprotokoll" },
    );
    state.cookies.set(SESSION_COOKIE, token);

    const shown = (await Page(params("1"))) as ReactElement<{
      children: ReactElement<ComponentProps<typeof RecordView>>;
      back: { href: string; label: string };
    }>;

    expect(shown.props.children.type).toBe(RecordView);
    expect(shown.props.children.props.variant).toBe("übergabe");
    expect(shown.props.back).toEqual({ href: "/patienten/1", label: "P 1" });
    expect(await listRecordReads(db(), id)).toMatchObject([
      {
        reader: `Max Muster · ${device.vehicle?.callSign}`,
        device: "eigenes Konto",
      },
    ]);
  });
});
