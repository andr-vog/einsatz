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

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createIncident } from "@/server/incidents/incidents";
import { listEntries } from "@/server/journal/journal";
import { listAnnouncements } from "@/server/patient-records/announcements";
import {
  findPatientDevice,
  PATIENT_DEVICE_SIGNED_OUT,
  setDevicePin,
  UHS_DEVICE_LOCKED,
} from "@/server/patient-records/patient-devices";
import {
  createRecord,
  NOT_WRITABLE,
  RECORD_NOT_FOUND,
} from "@/server/patient-records/records";
import {
  assignVehicle,
  deployForeignVehicleDirect,
} from "@/server/vehicles/frame-operation-vehicles";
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
import { liveEventsFor } from "@/test/live-events";
import {
  aUhs,
  aUhsAccount,
  aUhsTablet,
  PATIENT_COOKIE,
  SESSION_COOKIE,
  signInHelperDevice,
  signInUhsDevice,
  testKeyStore,
  testPatientContext,
} from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const {
  addRecordAddendumAction,
  closeIncidentAction,
  closeRecordAction,
  createRecordAction,
  announceRecordAction,
  handOverRecordAction,
  withdrawAnnouncementAction,
  linkRecordIncidentAction,
  lockDeviceAction,
  saveRecordValuesAction,
  signOutDeviceAction,
  unlockDeviceAction,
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

expectBadCallsRejected(
  actions,
  {
    createRecordAction: [
      rejects("an unknown kind", "Unbekannte Protokollart.", () =>
        createRecordAction("brief", null, false),
      ),
      rejects("a non-UUID Einsatz", INVALID_ID, () =>
        createRecordAction("patientenprotokoll", NOT_A_UUID, false),
      ),
    ],
    saveRecordValuesAction: [
      rejects("a non-UUID record", INVALID_ID, () =>
        saveRecordValuesAction(NOT_A_UUID, [
          { key: "befund.notfallsituation", value: "x", base: null },
        ]),
      ),
      rejects("an unknown record", RECORD_NOT_FOUND, () =>
        saveRecordValuesAction(UNKNOWN, [
          { key: "befund.notfallsituation", value: "x", base: null },
        ]),
      ),
      rejects("no list of changes", "Ungültige Änderungen.", async () =>
        saveRecordValuesAction(await firstRecordId(), undefined as Bad),
      ),
    ],
    closeRecordAction: [
      rejects("no input", "Unbekannte Abschlussart.", async () =>
        closeRecordAction(await firstRecordId(), undefined as Bad),
      ),
      rejects(
        "Rettungsdienst without call sign",
        "Der Funkrufname fehlt.",
        async () =>
          closeRecordAction(await firstRecordId(), {
            closure: "rettungsdienst",
          }),
      ),
    ],
    handOverRecordAction: [
      rejects("a non-UUID UHS", INVALID_ID, async () =>
        handOverRecordAction(await firstRecordId(), NOT_A_UUID),
      ),
      rejects("an unknown UHS", "Stelle nicht gefunden.", async () =>
        handOverRecordAction(await firstRecordId(), UNKNOWN),
      ),
    ],
    announceRecordAction: [
      rejects("a non-UUID UHS", INVALID_ID, async () =>
        announceRecordAction(await firstRecordId(), NOT_A_UUID, null),
      ),
      rejects("an unknown UHS", "Stelle nicht gefunden.", async () =>
        announceRecordAction(await firstRecordId(), UNKNOWN, null),
      ),
      rejects(
        "a negative arrival",
        "Eintreffen in 0 bis 240 Minuten angeben.",
        async () => announceRecordAction(await firstRecordId(), UNKNOWN, -5),
      ),
    ],
    withdrawAnnouncementAction: [
      rejects("a non-UUID record", INVALID_ID, () =>
        withdrawAnnouncementAction(NOT_A_UUID),
      ),
    ],
    addRecordAddendumAction: [
      rejects("an empty Nachtrag", "Der Nachtrag ist leer.", async () =>
        addRecordAddendumAction(await firstRecordId(), " "),
      ),
      rejects(
        "a Nachtrag on an open record",
        "Ein Nachtrag geht nur an ein abgeschlossenes Protokoll.",
        async () => addRecordAddendumAction(await firstRecordId(), "vergessen"),
      ),
    ],
    linkRecordIncidentAction: [
      rejects("a non-UUID Einsatz", INVALID_ID, async () =>
        linkRecordIncidentAction(await firstRecordId(), NOT_A_UUID),
      ),
      rejects("an unknown Einsatz", "Einsatz nicht gefunden.", async () =>
        linkRecordIncidentAction(await firstRecordId(), UNKNOWN),
      ),
    ],
    closeIncidentAction: [
      rejects("a non-UUID Einsatz", INVALID_ID, () =>
        closeIncidentAction(NOT_A_UUID),
      ),
      rejects(
        "an Einsatz the device may not close",
        "Diesen Einsatz kann dieses Gerät nicht abschließen.",
        () => closeIncidentAction(UNKNOWN),
      ),
    ],
    unlockDeviceAction: [
      rejects("no name", "Der Name fehlt.", () =>
        unlockDeviceAction("4711", undefined as Bad),
      ),
    ],
    lockDeviceAction: "takes no input",
    keepUnlockedAction: "takes no input",
    signOutDeviceAction: "takes no input",
  },
  {
    db,
    actAs,
    prepare: async (fixture) => {
      const stationId = await aUhs(db(), fixture.frameOperationId);
      state.cookies.set(PATIENT_COOKIE, await signInUhsDevice(db(), stationId));
      await createRecord(ctx(), await currentDevice(), {
        kind: "patientenprotokoll",
      });
    },
  },
);

/** Das erste Protokoll, ohne Lesezugriff (der stünde im Protokoll). */
async function firstRecordId(): Promise<string> {
  const { rows } = await db().query<{ id: string }>(
    "SELECT id FROM patient.records ORDER BY created_at LIMIT 1",
  );
  if (!rows[0]) throw new Error("kein Protokoll");
  return rows[0].id;
}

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

  it("creates, fills, hands over a record under the name of the device and its operator", async () => {
    const { op } = await aSignedInUhs();
    const uhs2 = await aUhs(db(), op.id, "UHS 2");

    expect(await createRecordAction("patientenprotokoll", null, false)).toEqual(
      {
        number: 1,
      },
    );
    const record = await firstRecordId();
    const saved = await saveRecordValuesAction(record, [
      { key: "befund.notfallsituation", value: "Kreislauf", base: null },
    ]);
    expect(saved).toEqual({
      versions: { "befund.notfallsituation": expect.any(String) },
    });
    expect(await handOverRecordAction(record, uhs2)).toEqual({});

    expect(
      (await listEntries(db(), op.id)).map((e) => [e.author, e.text]),
    ).toEqual(
      expect.arrayContaining([
        ["UHS 1 · UHS-Gerät 1 · Anna", "P 1 in UHS 1 aufgenommen"],
        ["UHS 1 · UHS-Gerät 1 · Anna", "P 1 an UHS 2 übergeben"],
      ]),
    );
    expect(
      await saveRecordValuesAction(record, [
        { key: "befund.notfallsituation", value: "anders", base: null },
      ]),
    ).toEqual({ error: NOT_WRITABLE });
  });

  it("does nothing while locked but unlock, and locks again on request", async () => {
    await aSignedInUhs(null);

    expect(await createRecordAction("patientenprotokoll", null, false)).toEqual(
      {
        error: UHS_DEVICE_LOCKED,
      },
    );
    expect(await unlockDeviceAction("1234", "Anna")).toEqual({
      error: "Die PIN stimmt nicht.",
    });
    expect(await unlockDeviceAction("4711", "Anna")).toEqual({});
    expect((await currentDevice()).operator).toBe("Anna");
    expect(await lockDeviceAction()).toEqual({});
    expect((await currentDevice()).locked).toBe(true);
  });

  it("signs itself out", async () => {
    await aSignedInUhs();

    expect(await signOutDeviceAction()).toEqual({});
    expect(state.cookies.has(PATIENT_COOKIE)).toBe(false);
  });
});

describe("as UHS-Tablet (Funktionskonto)", () => {
  it("unlocks for a person of its UHS with her Tablet-PIN, writes under her name and locks again", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const stationId = await aUhs(db(), op.id);
    const ute = await aUhsAccount(db(), op.id, stationId, {
      name: "Ute Leitung",
    });
    await setDevicePin(db(), ute.userId, "2468");
    const tablet = await aUhsTablet(db(), op.id, stationId, "UHS-Tablet-1");
    state.cookies.set(SESSION_COOKIE, tablet.token);

    expect(await createRecordAction("patientenprotokoll", null, false)).toEqual(
      { error: UHS_DEVICE_LOCKED },
    );
    expect(await unlockDeviceAction("1111", ute.userId)).toEqual({
      error: expect.stringMatching(/PIN/),
    });
    expect(await unlockDeviceAction("2468", ute.userId)).toEqual({});
    expect(await createRecordAction("patientenprotokoll", null, false)).toEqual(
      { number: 1 },
    );
    expect(await signOutDeviceAction()).toMatchObject({
      error: expect.any(String),
    });
    expect(await lockDeviceAction()).toEqual({});
    expect(await createRecordAction("patientenprotokoll", null, false)).toEqual(
      { error: UHS_DEVICE_LOCKED },
    );
  });
});

describe("as Helfer über das Konto", () => {
  it("writes its own records and has no lock", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    state.cookies.set(SESSION_COOKIE, await signInHelperDevice(db(), op.id));

    expect(await createRecordAction("einfaches-ereignis", null, false)).toEqual(
      {
        number: 1,
      },
    );
    expect(await unlockDeviceAction("4711", "Max")).toEqual({
      error: "Nur ein UHS-Gerät hat eine Sperre.",
    });
  });

  it("announces its patient at a UHS and withdraws it, live for the Führung", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const uhs = await aUhs(db(), op.id);
    state.cookies.set(SESSION_COOKIE, await signInHelperDevice(db(), op.id));
    await createRecordAction("einfaches-ereignis", null, false);
    const record = await firstRecordId();
    const announced = await liveEventsFor(op.id, () =>
      announceRecordAction(record, uhs, 10),
    );

    expect(announced).toEqual({ result: {}, events: 1 });
    expect(await listAnnouncements(db(), op.id, uhs)).toMatchObject([
      { recordId: record, number: 1 },
    ]);
    expect(await withdrawAnnouncementAction(record)).toEqual({});
    expect(await listAnnouncements(db(), op.id)).toEqual([]);
  });

  it("records a patient for the incident of its vehicle and then closes the incident on request", async () => {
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
    const incident = await createIncident(db(), {
      frameOperationId: op.id,
      title: "Läufer gestürzt",
      actor: "anna",
    });
    await assignVehicle(db(), {
      id: rtw.id,
      incidentId: incident.id,
      actor: "anna",
    });
    const uhs = await aUhs(db(), op.id);
    state.cookies.set(
      SESSION_COOKIE,
      await signInHelperDevice(db(), op.id, rtw.id),
    );

    expect(
      await createRecordAction("einfaches-ereignis", incident.id, false),
    ).toEqual({ number: 1 });
    expect(await handOverRecordAction(await firstRecordId(), uhs)).toEqual({
      incidentToClose: { id: incident.id, label: "E 1 Läufer gestürzt" },
    });
    expect(await closeIncidentAction(incident.id)).toEqual({});

    expect(
      (await listEntries(db(), op.id)).map((e) => [e.author, e.text]),
    ).toEqual(
      expect.arrayContaining([
        [
          "Max Muster · RTW 1/83-1",
          "P 1 von Max Muster (RTW 1/83-1) aufgenommen",
        ],
        ["Max Muster · RTW 1/83-1", "Einsatz 1 abgeschlossen: Läufer gestürzt"],
      ]),
    );
  });

  it("cannot sign itself out, and loses access with the assignment", async () => {
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    state.cookies.set(SESSION_COOKIE, await signInHelperDevice(db(), op.id));

    expect(await signOutDeviceAction()).toEqual({
      error: "Über das eigene Konto meldest du dich unter „Mein Dienst“ ab.",
    });
    await db().query(
      "UPDATE assignments SET ended_at = now(), ended_by = 'chef'",
    );
    expect(await createRecordAction("einfaches-ereignis", null, false)).toEqual(
      { error: PATIENT_DEVICE_SIGNED_OUT },
    );
  });
});
