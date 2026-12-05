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
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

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
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import * as actions from "./actions";

const { searchPatientRecordsAction } = actions;

const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.token = undefined;
});

/** Ein Rahmeneinsatz mit P 1 von „Max Müller“. */
async function aRecordOfMax() {
  const op = await createFrameOperation(db(), { name: "Stadtlauf" });
  const ctx = testPatientContext(db(), state.keys as never);
  const device = (await findPatientDevice(
    db(),
    await signInUhsDevice(db(), await aUhs(db(), op.id)),
  )) as PatientDevice;
  const { id } = await createRecord(ctx, device, {
    kind: "kleines-protokoll",
  });
  await saveRecordValues(ctx, device, id, [
    { key: "personalien.vorname", value: "Max", base: null },
    { key: "personalien.nachname", value: "Müller", base: null },
  ]);
  return { op, id };
}

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : await signInWithSecondFactor(db(), caller);
};

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["searchPatientRecordsAction"],
});

expectBadCallsRejected(
  actions,
  {
    searchPatientRecordsAction: [
      rejects(
        "a surname of one letter",
        "Der Nachname braucht mindestens zwei Zeichen.",
        () => searchPatientRecordsAction({ nachname: "M" }),
      ),
      rejects("no query at all", "Ungültige Suche.", () =>
        searchPatientRecordsAction(null as never),
      ),
      rejects(
        "a birth date that is no date",
        "Das Geburtsdatum ist ungültig.",
        () =>
          searchPatientRecordsAction({
            nachname: "Müller",
            geburtsdatum: "gestern",
          }),
      ),
    ],
  },
  { db, actAs },
);

describe("searchPatientRecordsAction", () => {
  it("finds the records of a patient for the Führung and logs each hit as a read", async () => {
    await actAs("fuehrung");
    const { op, id } = await aRecordOfMax();

    const result = await searchPatientRecordsAction({ nachname: "müller" });

    expect(result.hits).toMatchObject([
      {
        frameOperationId: op.id,
        frameOperationName: "Stadtlauf",
        number: 1,
        name: "Max Müller",
        createdAt: expect.any(String),
      },
    ]);
    expect(await listRecordReads(db(), id)).toHaveLength(1);
  });

  it("refuses a session without second factor and reads nothing", async () => {
    const { id } = await aRecordOfMax();
    state.token = await signIn(db(), "fuehrung");

    expect(await searchPatientRecordsAction({ nachname: "Müller" })).toEqual({
      error: "Die Auskunft braucht eine Anmeldung mit zweitem Faktor.",
    });
    expect(await listRecordReads(db(), id)).toEqual([]);
  });
});
