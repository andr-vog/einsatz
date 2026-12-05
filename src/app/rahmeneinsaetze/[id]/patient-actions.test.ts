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
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  findPatientDevice,
  redeemPatientCode,
} from "@/server/patient-records/patient-devices";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { aUhs, signInHelperDevice } from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./patient-actions";

const {
  createHelperCodeAsLeadAction,
  createUhsCodeAction,
  signOutPatientDeviceAction,
  signOutUhsDevicesAction,
} = actions;
const db = () => state.db as Db;
const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "createHelperCodeAsLeadAction",
    "createUhsCodeAction",
    "signOutPatientDeviceAction",
    "signOutUhsDevicesAction",
  ],
});

expectBadCallsRejected(
  actions,
  {
    createUhsCodeAction: [
      rejects("a non-UUID Stellen-ID", INVALID_ID, () =>
        createUhsCodeAction(NOT_A_UUID),
      ),
      rejects(
        "a Stelle that is no UHS",
        "UHS-Geräte gibt es nur für eine UHS.",
        (f) => createUhsCodeAction(f.stationId),
      ),
    ],
    signOutUhsDevicesAction: [
      rejects("a non-UUID Stellen-ID", INVALID_ID, () =>
        signOutUhsDevicesAction(NOT_A_UUID),
      ),
    ],
    createHelperCodeAsLeadAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        createHelperCodeAsLeadAction(NOT_A_UUID),
      ),
    ],
    signOutPatientDeviceAction: [
      rejects("a non-UUID Geräte-ID", "Gerät nicht gefunden.", () =>
        signOutPatientDeviceAction(NOT_A_UUID),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createUhsCodeAction: "takes no Rahmeneinsatz-ID",
    signOutUhsDevicesAction: "takes no Rahmeneinsatz-ID",
    createHelperCodeAsLeadAction: "takes only the Rahmeneinsatz-ID",
    signOutPatientDeviceAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("patient device actions", () => {
  it("hands out a UHS code in the name of the user, and signs the UHS-Geräte out", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);

    const result = await createUhsCodeAction(stationId);

    expect(result.expiresAt).toEqual(expect.any(String));
    const { token } = await redeemPatientCode(db(), {
      code: result.code ?? "",
      pin: "4711",
    });
    expect(await findPatientDevice(db(), token)).not.toBeNull();
    expect(
      (await listLogEntries(db(), op.id)).find(
        (e) => e.kind === "uhs-code-erzeugt",
      ),
    ).toMatchObject({ actor: "chef" });

    expect(await signOutUhsDevicesAction(stationId)).toEqual({});
    expect(await findPatientDevice(db(), token)).toBeNull();
  });

  it("hands out a helper code and signs a single device out", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });

    const { code } = await createHelperCodeAsLeadAction(op.id);
    const { token } = await redeemPatientCode(db(), {
      code: code ?? "",
      holderName: "Max Muster",
    });
    const device = await findPatientDevice(db(), token);

    expect(await signOutPatientDeviceAction(device?.id ?? "")).toEqual({});
    expect(await findPatientDevice(db(), token)).toBeNull();
  });

  it("refuses a device of another Rahmeneinsatz to a Mitarbeit that leads only this one", async () => {
    const other = await createFrameOperation(db(), { name: "Fest" });
    const device = await findPatientDevice(
      db(),
      await signInHelperDevice(db(), other.id),
    );
    await actAs("mitarbeit");

    await expect(
      signOutPatientDeviceAction(device?.id ?? ""),
    ).rejects.toMatchObject({ redirectTo: "/rahmeneinsaetze" });
  });
});
