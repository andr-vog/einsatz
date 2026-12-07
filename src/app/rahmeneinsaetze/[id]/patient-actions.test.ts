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
import type { PatientDevice } from "@/server/patient-records/patient-devices";
import { listRecordArchives } from "@/server/patient-records/record-archives";
import { createRecord } from "@/server/patient-records/records";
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
  aUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./patient-actions";

const { createRecordArchivesAction, saveFramePatientSettingsAction } = actions;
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
  leadOnly: ["createRecordArchivesAction", "saveFramePatientSettingsAction"],
});

expectBadCallsRejected(
  actions,
  {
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
    createRecordArchivesAction: "takes only the Rahmeneinsatz-ID",
    saveFramePatientSettingsAction: "takes only the Rahmeneinsatz-ID",
  },
  { db, actAs },
);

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
    const device = (await aUhsDevice(
      db(),
      await aUhs(db(), op.id),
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
