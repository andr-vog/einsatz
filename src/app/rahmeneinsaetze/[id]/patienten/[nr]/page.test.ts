import { randomUUID } from "node:crypto";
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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import type { ComponentProps, ReactElement } from "react";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import type { RecordLiveView } from "@/patient-records/RecordLiveView";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  findPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { listRecordReads } from "@/server/patient-records/read-log";
import {
  createRecord,
  saveRecordValues,
} from "@/server/patient-records/records";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import {
  aUhs,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import Page from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : await signInWithSecondFactor(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.keys = testKeyStore();
});

expectPageRequiresLogin(Page, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: randomUUID(), nr: "1" }) }),
  refuses: ["mitarbeit"],
});

const visit = async (id: string, nr = "1") =>
  (
    (await Page({ params: Promise.resolve({ id, nr }) })) as ReactElement<{
      children: ReactElement<ComponentProps<typeof RecordLiveView>>;
    }>
  ).props.children.props;

async function aConfidentialRecord() {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const stationId = await aUhs(db, op.id);
  const device = (await findPatientDevice(
    db,
    await signInUhsDevice(db, stationId),
  )) as PatientDevice;
  const ctx = testPatientContext(db, state.keys as never);
  const { id } = await createRecord(ctx, device, {
    kind: "patientenprotokoll",
  });
  await saveRecordValues(ctx, device, id, [
    { key: "personalien.nachname", value: "Maier", base: null },
    { key: "personalien.vertraulich", value: true, base: null },
  ]);
  return { op, id };
}

describe("reading a Patientenprotokoll", () => {
  it("shows the Führung the whole record live and logs the read with user and browser", async () => {
    await actAs("fuehrung");
    const { op, id } = await aConfidentialRecord();

    const props = await visit(op.id);

    expect(props.frameOperationId).toBe(op.id);
    expect(props.data.values["personalien.nachname"]).toBe("Maier");
    expect(await listRecordReads(db, id)).toMatchObject([
      { device: expect.stringMatching(/^Browser [0-9a-f]{8}$/) },
    ]);
  });

  it("hides name and address from an assigned Mitarbeit under Erhöhte Vertraulichkeit", async () => {
    await actAs("mitarbeit");
    const { op } = await aConfidentialRecord();
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id as string, "chef");

    const props = await visit(op.id);

    expect(props.data.values["personalien.nachname"]).toBeUndefined();
    expect(props.data.confidentialHidden).toBe(true);
  });

  it("is not found for an admin while the Rahmeneinsatz runs, and for an unknown number", async () => {
    await actAs("admin");
    const { op, id } = await aConfidentialRecord();

    await expect(visit(op.id)).rejects.toMatchObject({ notFound: true });
    await actAs("fuehrung");
    await expect(visit(op.id, "2")).rejects.toMatchObject({ notFound: true });
    await expect(visit(op.id, "x")).rejects.toMatchObject({ notFound: true });
    expect(await listRecordReads(db, id)).toEqual([]);
  });

  it("shows a session without second factor nothing and logs no read", async () => {
    const { op, id } = await aConfidentialRecord();
    state.token = await signIn(db, "fuehrung");

    expect(
      (
        (await Page({
          params: Promise.resolve({ id: op.id, nr: "1" }),
        })) as ReactElement
      ).type,
    ).toBe(PatientSecondFactorRequired);
    expect(await listRecordReads(db, id)).toEqual([]);
  });
});
