import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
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
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import {
  findPatientDevice,
  type PatientDevice,
  redeemPatientCode,
} from "@/server/patient-records/patient-devices";
import { listRecordArchives } from "@/server/patient-records/record-archives";
import { createRecord } from "@/server/patient-records/records";
import { deployForeignVehicleDirect } from "@/server/vehicles/frame-operation-vehicles";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInHelperDevice,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./patient-actions";

const {
  createHelperCodeAsLeadAction,
  createRecordArchivesAction,
  createUhsCodeAction,
  saveFramePatientSettingsAction,
  signOutPatientDeviceAction,
  signOutUhsDevicesAction,
} = actions;
const db = () => state.db as Db;
const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db(), caller);
};

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "createHelperCodeAsLeadAction",
    "createRecordArchivesAction",
    "createUhsCodeAction",
    "saveFramePatientSettingsAction",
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
      rejects("a non-UUID Fahrzeug", INVALID_ID, (f) =>
        createHelperCodeAsLeadAction(f.frameOperationId, NOT_A_UUID),
      ),
    ],
    signOutPatientDeviceAction: [
      rejects("a non-UUID Geräte-ID", "Gerät nicht gefunden.", () =>
        signOutPatientDeviceAction(NOT_A_UUID),
      ),
    ],
    createRecordArchivesAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        createRecordArchivesAction(NOT_A_UUID),
      ),
      rejects(
        "a Rahmeneinsatz that is still running",
        "Das PDF/A der Patientenprotokolle entsteht erst nach dem Ende des Rahmeneinsatzes.",
        (f) => createRecordArchivesAction(f.frameOperationId),
      ),
    ],
    saveFramePatientSettingsAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        saveFramePatientSettingsAction(NOT_A_UUID, {
          disabledKinds: [],
          extraFields: [],
        }),
      ),
      rejects(
        "every Protokollart switched off",
        "Mindestens eine Protokollart muss angeboten bleiben.",
        (f) =>
          saveFramePatientSettingsAction(f.frameOperationId, {
            disabledKinds: [
              "einfaches-ereignis",
              "kleines-protokoll",
              "verzichtserklaerung",
              "patientenprotokoll",
            ],
            extraFields: [],
          }),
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
    createHelperCodeAsLeadAction: {
      error: "Fahrzeug nicht gefunden.",
      call: (objects, frameOperationIdOfB) =>
        createHelperCodeAsLeadAction(
          frameOperationIdOfB,
          objects.frameOperationVehicleId,
        ),
    },
    signOutPatientDeviceAction: "takes no Rahmeneinsatz-ID",
    createRecordArchivesAction: "takes only the Rahmeneinsatz-ID",
    saveFramePatientSettingsAction: "takes only the Rahmeneinsatz-ID",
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

  it("hands out a helper code for a deployed vehicle", async () => {
    state.token = await signInAs(db(), "chef");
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

    const { code } = await createHelperCodeAsLeadAction(op.id, rtw.id);
    const { token } = await redeemPatientCode(db(), {
      code: code ?? "",
      holderName: "Max Muster",
    });

    expect((await findPatientDevice(db(), token))?.vehicle).toMatchObject({
      id: rtw.id,
      callSign: "RTW 1/83-1",
    });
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
    ).rejects.toMatchObject({ redirectTo: "/uebersicht" });
  });
});

describe("saveFramePatientSettingsAction", () => {
  it("stores the settings in the name of the user", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });

    expect(
      await saveFramePatientSettingsAction(op.id, {
        disabledKinds: ["verzichtserklaerung"],
        extraFields: [],
      }),
    ).toEqual({});

    expect(await readFramePatientSettings(db(), op.id)).toEqual({
      disabledKinds: ["verzichtserklaerung"],
      extraFields: [],
    });
    expect(
      (await listLogEntries(db(), op.id)).find(
        (e) => e.kind === "patientenprotokoll-konfiguriert",
      ),
    ).toMatchObject({ actor: "chef" });
  });

  it("changes nothing in a closed Rahmeneinsatz", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    await closeFrameOperation(db(), op.id, "chef");

    const result = await saveFramePatientSettingsAction(op.id, {
      disabledKinds: ["verzichtserklaerung"],
      extraFields: [],
    });

    expect(result.error).toEqual(expect.any(String));
    expect((await readFramePatientSettings(db(), op.id)).disabledKinds).toEqual(
      [],
    );
  });
});

describe("createRecordArchivesAction", () => {
  it("makes the missing PDF/A of a closed Rahmeneinsatz in the name of the user", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const device = (await findPatientDevice(
      db(),
      await signInUhsDevice(db(), await aUhs(db(), op.id)),
    )) as PatientDevice;
    await createRecord(testPatientContext(db(), state.keys as never), device, {
      kind: "einfaches-ereignis",
    });
    await closeFrameOperation(db(), op.id, "chef");

    expect(await createRecordArchivesAction(op.id)).toEqual({});
    expect(
      (await listRecordArchives(db(), op.id)).map((a) => a.number),
    ).toEqual([1]);
    expect(
      (await listLogEntries(db(), op.id)).find(
        (e) => e.kind === "patientenprotokolle-abgelegt",
      ),
    ).toMatchObject({ actor: "chef" });
  });
});
