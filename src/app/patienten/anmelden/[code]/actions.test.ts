import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
}));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => state.db,
  patientRecordsEnabled: () => true,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
    set: (name: string, value: string) => state.cookies.set(name, value),
    delete: () => {},
  }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  createHelperCode,
  createUhsCode,
  findPatientDevice,
  INVALID_PATIENT_CODE,
} from "@/server/patient-records/patient-devices";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresPatientDevice,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { aUhs, PATIENT_COOKIE } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const { redeemPatientCodeAction } = actions;
const db = () => state.db as Db;

const actAs: ActAs = async (caller) => {
  state.cookies.clear();
  if (caller !== "anonymous") {
    state.cookies.set("einsatz_session", await signIn(db(), caller));
  }
};

beforeEach(async () => {
  state.db = await freshDb();
  state.cookies.clear();
});

expectEveryActionRequiresPatientDevice(actions, {
  public: ["redeemPatientCodeAction"],
  signOut: async () => state.cookies.clear(),
});

expectBadCallsRejected(
  actions,
  {
    redeemPatientCodeAction: [
      rejects("no code", INVALID_PATIENT_CODE, () =>
        redeemPatientCodeAction(undefined as Bad, {}),
      ),
      rejects("an unknown code", INVALID_PATIENT_CODE, () =>
        redeemPatientCodeAction("x".repeat(43), { pin: "4711" }),
      ),
    ],
  },
  { db, actAs },
);

describe("redeemPatientCodeAction", () => {
  it("signs a UHS-Gerät in with its PIN, locked, and leads to the records", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const { code } = await createUhsCode(db(), { stationId, actor: "chef" });

    expect(await redeemPatientCodeAction(code, { pin: "12" })).toEqual({
      error: "Die PIN hat vier bis acht Ziffern.",
    });
    await expect(
      redeemPatientCodeAction(code, { pin: "4711" }),
    ).rejects.toMatchObject({ redirectTo: "/patienten" });

    const device = await findPatientDevice(
      db(),
      state.cookies.get(PATIENT_COOKIE) ?? "",
    );
    expect(device).toMatchObject({
      kind: "uhs",
      stationName: "UHS 1",
      locked: true,
    });
    expect(await redeemPatientCodeAction(code, { pin: "4711" })).toEqual({
      error: INVALID_PATIENT_CODE,
    });
  });

  it("signs a Helfergerät in under the name of the helper", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const { code } = await createHelperCode(db(), {
      frameOperationId: op.id,
      stationId: null,
      actor: "chef",
    });

    await expect(
      redeemPatientCodeAction(code, { holderName: "Max Muster" }),
    ).rejects.toMatchObject({ redirectTo: "/patienten" });

    expect(
      await findPatientDevice(db(), state.cookies.get(PATIENT_COOKIE) ?? ""),
    ).toMatchObject({ kind: "helfer", holderName: "Max Muster" });
  });
});
