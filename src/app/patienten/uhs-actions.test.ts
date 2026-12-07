import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

// IO-/Trust-Grenzen faken, damit die echte Action-Logik unverändert läuft.
const state = vi.hoisted(() => ({
  db: undefined as unknown,
  keys: undefined as unknown,
  cookies: new Map<string, string>(),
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
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { value };
    },
    set: (name: string, value: string) => state.cookies.set(name, value),
    delete: ({ name }: { name: string }) => state.cookies.delete(name),
  }),
}));

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { listEntries } from "@/server/journal/journal";
import {
  accountPatientDevice,
  findPatientDevice,
  type PatientDevice,
  UHS_DEVICE_LOCKED,
} from "@/server/patient-records/patient-devices";
import { uhsBoard } from "@/server/patient-records/placements";
import {
  createRecord,
  listLagePatients,
  NOT_WRITABLE,
  RECORD_NOT_FOUND,
} from "@/server/patient-records/records";
import {
  HANDOVER_NOT_FOUND,
  listHandedIncidents,
} from "@/server/uhs/uhs-handovers";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresPatientDevice,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import {
  aHelperAccount,
  aUhs,
  aUhsAccount,
  PATIENT_COOKIE,
  SESSION_COOKIE,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import * as actions from "./uhs-actions";

const {
  admitHandoverAction,
  admitToSectionAction,
  createUhsSectionAction,
  finishHandoverAction,
  moveUhsSectionAction,
  placeRecordAction,
  retireUhsSectionAction,
  updateUhsSectionAction,
} = actions;

const db = () => state.db as Db;
const ctx = () => testPatientContext(db(), state.keys as never);

/** Ein Nutzer ist angemeldet – zählt für Geräte-Actions nicht. */
const actAs: ActAs = async (caller) => {
  const device = state.cookies.get(PATIENT_COOKIE);
  state.cookies.clear();
  if (device) state.cookies.set(PATIENT_COOKIE, device);
  if (caller !== "anonymous") {
    state.cookies.set("einsatz_session", await signIn(db(), caller));
  }
};

beforeEach(async () => {
  state.db = await freshDb();
  state.keys = testKeyStore();
  state.cookies.clear();
});

async function currentDevice() {
  const token = state.cookies.get(PATIENT_COOKIE) as string;
  const device = await findPatientDevice(db(), token);
  if (!device) throw new Error("kein Gerät");
  return device;
}

expectEveryActionRequiresPatientDevice(actions, {
  signOut: async () => {
    state.cookies.clear();
    state.cookies.set("einsatz_session", await signIn(db(), "fuehrung"));
  },
});

const UNKNOWN = "00000000-0000-4000-8000-000000000001";

async function firstRecordId(): Promise<string> {
  const { rows } = await db().query<{ id: string }>(
    "SELECT id FROM patient.records ORDER BY created_at LIMIT 1",
  );
  if (!rows[0]) throw new Error("kein Protokoll");
  return rows[0].id;
}

async function ownSection(name = "Sichtung"): Promise<string> {
  const device = await currentDevice();
  const sections = await listUhsSections(db(), device.frameOperationId);
  const section = sections.find(
    (s) => s.stationId === device.stationId && s.name === name,
  );
  if (!section) throw new Error(name);
  return section.id;
}

expectBadCallsRejected(
  actions,
  {
    placeRecordAction: [
      rejects("a non-UUID record", INVALID_ID, async () =>
        placeRecordAction(NOT_A_UUID, await ownSection()),
      ),
      rejects("an unknown record", RECORD_NOT_FOUND, async () =>
        placeRecordAction(UNKNOWN, await ownSection()),
      ),
      rejects("an unknown section", "Bereich nicht gefunden.", async () =>
        placeRecordAction(await firstRecordId(), UNKNOWN),
      ),
      rejects(
        "the entrance it is already in",
        "Der Patient ist schon im Eingang.",
        async () => placeRecordAction(await firstRecordId(), null),
      ),
    ],
    admitToSectionAction: [
      rejects("a non-UUID section", INVALID_ID, () =>
        admitToSectionAction(NOT_A_UUID),
      ),
      rejects("an unknown section", "Bereich nicht gefunden.", () =>
        admitToSectionAction(UNKNOWN),
      ),
    ],
    createUhsSectionAction: [
      rejects("no name", "Der Bereich braucht einen Namen.", () =>
        createUhsSectionAction({ name: " " }),
      ),
      rejects("no input", "Angaben zum Bereich fehlen.", () =>
        createUhsSectionAction(undefined as Bad),
      ),
      rejects(
        "a name the UHS has",
        "Einen Bereich mit diesem Namen hat die UHS schon.",
        () => createUhsSectionAction({ name: "Sichtung" }),
      ),
    ],
    updateUhsSectionAction: [
      rejects("a non-UUID section", INVALID_ID, () =>
        updateUhsSectionAction(NOT_A_UUID, { name: "X" }),
      ),
      rejects(
        "bad places",
        "Plätze: eine ganze Zahl von 1 bis 999 oder leer.",
        async () =>
          updateUhsSectionAction(await ownSection(), { name: "X", places: -1 }),
      ),
    ],
    moveUhsSectionAction: [
      rejects("an unknown direction", "Unbekannte Richtung.", async () =>
        moveUhsSectionAction(await ownSection(), "links"),
      ),
    ],
    retireUhsSectionAction: [
      rejects("an unknown section", "Bereich nicht gefunden.", () =>
        retireUhsSectionAction(UNKNOWN),
      ),
    ],
    finishHandoverAction: [
      rejects("an Einsatz not handed over", HANDOVER_NOT_FOUND, () =>
        finishHandoverAction(UNKNOWN),
      ),
    ],
    admitHandoverAction: [
      rejects("a non-UUID Einsatz", INVALID_ID, () =>
        admitHandoverAction(NOT_A_UUID),
      ),
      rejects("an Einsatz not handed over", "Einsatz nicht gefunden.", () =>
        admitHandoverAction(UNKNOWN),
      ),
    ],
  },
  {
    db,
    actAs,
    prepare: async (fixture) => {
      const stationId = await aUhs(db(), fixture.frameOperationId, "UHS Test");
      state.cookies.set(PATIENT_COOKIE, await signInUhsDevice(db(), stationId));
      await createRecord(ctx(), await currentDevice(), {
        kind: "patientenprotokoll",
      });
    },
  },
);

describe("as UHS-Gerät", () => {
  async function aSignedInUhs(operator: string | null = "Anna") {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    state.cookies.set(
      PATIENT_COOKIE,
      await signInUhsDevice(db(), stationId, operator),
    );
    return { op, stationId };
  }

  it("admits a patient into a section and moves him, without ETB entry for the move", async () => {
    const { op, stationId } = await aSignedInUhs();

    expect(await admitToSectionAction(await ownSection("Sichtung"))).toEqual({
      number: 1,
    });
    const before = (await listEntries(db(), op.id)).length;
    expect(
      await placeRecordAction(
        await firstRecordId(),
        await ownSection("Behandlung liegend"),
      ),
    ).toEqual({});

    const [card] = await uhsBoard(db(), op.id, stationId);
    expect(card.sectionId).toBe(await ownSection("Behandlung liegend"));
    expect((await listEntries(db(), op.id)).length).toBe(before);
  });

  it("manages the sections of its own UHS under the name of device and operator", async () => {
    const { op } = await aSignedInUhs();

    expect(await createUhsSectionAction({ name: "Ruhe", places: 2 })).toEqual(
      {},
    );
    const ruhe = await ownSection("Ruhe");
    expect(await updateUhsSectionAction(ruhe, { name: "Ruhezone" })).toEqual(
      {},
    );
    expect(
      await moveUhsSectionAction(await ownSection("Ruhezone"), "up"),
    ).toEqual({});
    expect(await retireUhsSectionAction(ruhe)).toEqual({});

    expect(
      (await listLogEntries(db(), op.id))
        .filter((e) => e.kind.startsWith("uhs-bereich"))
        .map((e) => [e.actor, e.kind]),
    ).toEqual(
      expect.arrayContaining([
        ["UHS 1 · UHS-Gerät 1 · Anna", "uhs-bereich-angelegt"],
        ["UHS 1 · UHS-Gerät 1 · Anna", "uhs-bereich-geändert"],
        ["UHS 1 · UHS-Gerät 1 · Anna", "uhs-bereich-stillgelegt"],
      ]),
    );
  });

  it("refuses to retire a section with a patient in it", async () => {
    await aSignedInUhs();
    const sichtung = await ownSection("Sichtung");
    await admitToSectionAction(sichtung);
    expect(await retireUhsSectionAction(sichtung)).toEqual({
      error:
        "Im Bereich liegen noch Patienten; erst verlegen, dann stilllegen.",
    });
  });

  it("marks an Einsatz handed over to its UHS as done", async () => {
    const { op, stationId } = await aSignedInUhs();
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });
    await closeIncident(db(), {
      id: incident.id,
      actor: "chef",
      handOverTo: stationId,
    });

    expect(await finishHandoverAction(incident.id)).toEqual({});
    expect(await listHandedIncidents(db(), op.id)).toEqual([]);
  });

  it("admits the patient of an Einsatz handed over to its UHS: linked, in the entrance, handover done", async () => {
    const { op, stationId } = await aSignedInUhs();
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });
    await closeIncident(db(), {
      id: incident.id,
      actor: "chef",
      handOverTo: stationId,
    });

    expect(await admitHandoverAction(incident.id)).toEqual({ number: 1 });

    const [card] = await uhsBoard(db(), op.id, stationId);
    expect(card.sectionId).toBeNull();
    expect((await listLagePatients(db(), op.id))[0].incidentId).toBe(
      incident.id,
    );
    expect(await listHandedIncidents(db(), op.id)).toEqual([]);
    expect(await admitHandoverAction(incident.id)).toEqual({
      error: "Einsatz nicht gefunden.",
    });
  });

  it("does nothing while locked", async () => {
    await aSignedInUhs(null);
    expect(await createUhsSectionAction({ name: "Ruhe" })).toEqual({
      error: UHS_DEVICE_LOCKED,
    });
  });

  it("cannot touch the sections of another UHS", async () => {
    const { op } = await aSignedInUhs();
    const other = await aUhs(db(), op.id, "UHS 2");
    const foreign = (await listUhsSections(db(), op.id)).find(
      (s) => s.stationId === other,
    );
    expect(await retireUhsSectionAction(foreign?.id ?? "")).toEqual({
      error: "Bereich nicht gefunden.",
    });
  });
});

describe("as Helfergerät", () => {
  it("has no board", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const helper = await aHelperAccount(db(), op.id);
    state.cookies.set(SESSION_COOKIE, helper.token);
    await createRecord(
      ctx(),
      (await accountPatientDevice(db(), helper.userId)) as PatientDevice,
      {
        kind: "patientenprotokoll",
      },
    );
    expect(await placeRecordAction(await firstRecordId(), null)).toEqual({
      error: "Nur ein UHS-Gerät führt eine Belegung.",
    });
    expect(NOT_WRITABLE).toBeTruthy();
  });
});

describe("als UHS-Helfer über das Konto", () => {
  it("places and admits patients, but leaves the sections to the UHS-Leitung", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const helper = await aUhsAccount(db(), op.id, stationId);
    state.cookies.set(SESSION_COOKIE, helper.token);
    const sichtung = (await listUhsSections(db(), op.id)).find(
      (s) => s.stationId === stationId && s.name === "Sichtung",
    );

    expect(await admitToSectionAction(sichtung?.id ?? "")).toEqual({
      number: 1,
    });
    expect(await createUhsSectionAction({ name: "Ruhe" })).toEqual({
      error: "Bereiche pflegt die UHS-Leitung.",
    });

    const lead = await aUhsAccount(db(), op.id, stationId, {
      lead: true,
      secondFactor: true,
    });
    state.cookies.set(SESSION_COOKIE, lead.token);
    expect(await createUhsSectionAction({ name: "Ruhe" })).toEqual({});
  });
});
