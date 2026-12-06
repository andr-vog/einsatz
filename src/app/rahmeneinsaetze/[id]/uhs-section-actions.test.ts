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
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { placeRecord } from "@/server/patient-records/placements";
import { createRecord } from "@/server/patient-records/records";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./uhs-section-actions";

const {
  createUhsSectionAsLeadAction,
  moveUhsSectionAsLeadAction,
  retireUhsSectionAsLeadAction,
  updateUhsSectionAsLeadAction,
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

const UNKNOWN = "00000000-0000-4000-8000-000000000001";

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "createUhsSectionAsLeadAction",
    "moveUhsSectionAsLeadAction",
    "retireUhsSectionAsLeadAction",
    "updateUhsSectionAsLeadAction",
  ],
});

expectBadCallsRejected(
  actions,
  {
    createUhsSectionAsLeadAction: [
      rejects("a non-UUID Stellen-ID", INVALID_ID, () =>
        createUhsSectionAsLeadAction(NOT_A_UUID, { name: "Ruhe" }),
      ),
      rejects("a Stelle that is no UHS", "UHS nicht gefunden.", (f) =>
        createUhsSectionAsLeadAction(f.stationId, { name: "Ruhe" }),
      ),
      rejects("no input", "Angaben zum Bereich fehlen.", (f) =>
        createUhsSectionAsLeadAction(f.stationId, undefined as Bad),
      ),
    ],
    updateUhsSectionAsLeadAction: [
      rejects("a non-UUID Bereich", INVALID_ID, () =>
        updateUhsSectionAsLeadAction(NOT_A_UUID, { name: "Ruhe" }),
      ),
      rejects("an unknown Bereich", "Bereich nicht gefunden.", () =>
        updateUhsSectionAsLeadAction(UNKNOWN, { name: "Ruhe" }),
      ),
    ],
    moveUhsSectionAsLeadAction: [
      rejects("an unknown direction", "Unbekannte Richtung.", () =>
        moveUhsSectionAsLeadAction(UNKNOWN, "links"),
      ),
    ],
    retireUhsSectionAsLeadAction: [
      rejects("an unknown Bereich", "Bereich nicht gefunden.", () =>
        retireUhsSectionAsLeadAction(UNKNOWN),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createUhsSectionAsLeadAction: "takes no Rahmeneinsatz-ID",
    updateUhsSectionAsLeadAction: "takes no Rahmeneinsatz-ID",
    moveUhsSectionAsLeadAction: "takes no Rahmeneinsatz-ID",
    retireUhsSectionAsLeadAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("UHS-Bereiche as Führung", () => {
  it("creates, changes, moves and retires sections in the name of the user", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);

    expect(
      await createUhsSectionAsLeadAction(stationId, {
        name: "Ruhe",
        places: 2,
      }),
    ).toEqual({});
    const ruhe = (await listUhsSections(db(), op.id)).find(
      (s) => s.name === "Ruhe",
    );
    expect(
      await updateUhsSectionAsLeadAction(ruhe?.id ?? "", {
        name: "Ruhezone",
        color: "violet",
      }),
    ).toEqual({});
    expect(await moveUhsSectionAsLeadAction(ruhe?.id ?? "", "up")).toEqual({});
    expect(await retireUhsSectionAsLeadAction(ruhe?.id ?? "")).toEqual({});

    expect(
      (await listLogEntries(db(), op.id))
        .filter((e) => e.kind.startsWith("uhs-bereich"))
        .map((e) => e.actor),
    ).toEqual(["chef", "chef", "chef"]);
  });

  it("refuses to retire a section with a patient in it", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const device = await findPatientDevice(
      db(),
      await signInUhsDevice(db(), stationId),
    );
    if (!device) throw new Error("kein Gerät");
    const ctx = testPatientContext(db(), state.keys as never);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    const [sichtung] = await listUhsSections(db(), op.id);
    await placeRecord(ctx, device, id, sichtung.id);

    expect(await retireUhsSectionAsLeadAction(sichtung.id)).toEqual({
      error:
        "Im Bereich liegen noch Patienten; erst verlegen, dann stilllegen.",
    });
  });

  it("changes nothing in a closed Rahmeneinsatz", async () => {
    state.token = await signInAs(db(), "chef");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    await closeFrameOperation(db(), op.id, "chef");

    expect(
      (await createUhsSectionAsLeadAction(stationId, { name: "Ruhe" })).error,
    ).toEqual(expect.any(String));
  });
});
