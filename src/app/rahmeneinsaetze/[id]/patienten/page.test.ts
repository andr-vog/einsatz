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

import type { ComponentProps } from "react";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import type { PatientOverview } from "@/patient-records/PatientOverview";
import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  findPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { createRecord } from "@/server/patient-records/records";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import {
  aUhs,
  signInHelperDevice,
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
  props: () => ({ params: Promise.resolve({ id: randomUUID() }) }),
  refuses: ["mitarbeit"],
});

const visit = async (id: string) =>
  (await Page({ params: Promise.resolve({ id }) })) as {
    props: ComponentProps<typeof PatientOverview>;
  };

async function aFrameOperationWithRecord() {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const stationId = await aUhs(db, op.id);
  const token = await signInUhsDevice(db, stationId);
  await signInHelperDevice(db, op.id);
  const device = (await findPatientDevice(db, token)) as PatientDevice;
  await createRecord(testPatientContext(db, state.keys as never), device, {
    kind: "patientenprotokoll",
  });
  return { op, stationId };
}

describe("Patientenprotokolle of a Rahmeneinsatz", () => {
  it("shows the Führung the records and the devices per UHS", async () => {
    await actAs("fuehrung");
    const { op } = await aFrameOperationWithRecord();

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      frameOperationName: "Stadtlauf",
      canRead: true,
      records: [{ number: 1, holder: "UHS 1", status: "offen" }],
    });
    expect(props.devices?.stations).toMatchObject([
      { name: "UHS 1", devices: [{ label: "UHS-Gerät 1" }] },
    ]);
    expect(props.devices?.helpers).toMatchObject([
      { label: "Helfergerät 1 · Max Muster" },
    ]);
  });

  it("shows an admin only the list while the Rahmeneinsatz runs", async () => {
    await actAs("admin");
    const { op } = await aFrameOperationWithRecord();

    const { props } = await visit(op.id);

    expect(props.canRead).toBe(false);
    expect(props.records).toHaveLength(1);
    expect(props.devices).not.toBeNull();
  });

  it("lets an assigned Mitarbeit read, without the devices", async () => {
    await actAs("mitarbeit");
    const { op } = await aFrameOperationWithRecord();
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id as string, "chef");

    const { props } = await visit(op.id);

    expect(props.canRead).toBe(true);
    expect(props.devices).toBeNull();
  });

  it("is not found for an unknown Rahmeneinsatz", async () => {
    await actAs("fuehrung");

    await expect(visit(randomUUID())).rejects.toMatchObject({ notFound: true });
  });

  it("shows a session without second factor nothing", async () => {
    const { op } = await aFrameOperationWithRecord();
    state.token = await signIn(db, "fuehrung");

    expect(
      (
        (await Page({ params: Promise.resolve({ id: op.id }) })) as {
          type: unknown;
        }
      ).type,
    ).toBe(PatientSecondFactorRequired);
  });
});
