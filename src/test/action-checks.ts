import { beforeEach, describe, expect, it } from "vitest";
import * as accountActions from "@/app/account/actions";
import * as startActions from "@/app/actions";
import * as settingsActions from "@/app/admin/einstellungen/actions";
import * as helferActions from "@/app/admin/helfer/actions";
import * as patientRecordTemplateActions from "@/app/admin/patientenprotokoll/actions";
import * as masterDataActions from "@/app/admin/stammdaten/actions";
import * as defaultViewActions from "@/app/admin/stammdaten/default-view-actions";
import * as systemLogActions from "@/app/admin/systemprotokoll/actions";
import * as exerciseActions from "@/app/admin/uebungen/actions";
import * as adminUsersActions from "@/app/admin/users/actions";
import * as dashboardActions from "@/app/dashboard/actions";
import * as assignmentActions from "@/app/rahmeneinsaetze/[id]/assignment-actions";
import * as incidentActions from "@/app/rahmeneinsaetze/[id]/incident-actions";
import * as memberActions from "@/app/rahmeneinsaetze/[id]/member-actions";
import * as patientActions from "@/app/rahmeneinsaetze/[id]/patient-actions";
import * as registrationActions from "@/app/rahmeneinsaetze/[id]/registration-actions";
import * as traccarActions from "@/app/rahmeneinsaetze/[id]/traccar-actions";
import * as uhsSectionActions from "@/app/rahmeneinsaetze/[id]/uhs-section-actions";
import * as vehicleActions from "@/app/rahmeneinsaetze/[id]/vehicle-actions";
import * as viewLinkActions from "@/app/rahmeneinsaetze/[id]/view-link-actions";
import * as createActions from "@/app/rahmeneinsaetze/actions";
import * as lifecycleActions from "@/app/rahmeneinsaetze/lifecycle-actions";
import { assignMember } from "@/server/auth/frame-operation-members";
import type { Role } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { PATIENT_DEVICE_SIGNED_OUT } from "@/server/patient-records/patient-devices";
import { ROOM_SIGNED_OUT } from "@/server/staging/room-devices";
import type { BadCalls } from "./bad-calls/bad-call";
import { snapshotDbAndUploads } from "./db-snapshot";
import {
  type Fixture,
  type MapObjects,
  oneOfEach,
  oneOfEachIn,
} from "./frame-operation-fixture";
import { uploadsDirPerTest } from "./uploads-dir";

/** A `"use server"` module, imported whole: `import * as actions from "./actions"`. */
export type ActionModule = Record<string, unknown>;

/** Who calls the next action; the test file owns the mocked cookie state. */
export type ActAs = (caller: "anonymous" | Role) => Promise<void>;

/**
 * Admin-only by AC-6, whatever a test file declares: every export of the user
 * administration, the Systemprotokoll, the Einstellungen and the Übungen, including the
 * Protokollvorlagen of the Patientenprotokoll and the
 * Standardausschnitt der Organisation in the Stammdaten.
 */
const ADMIN_ONLY: ReadonlySet<unknown> = new Set([
  ...Object.values(adminUsersActions),
  ...Object.values(systemLogActions),
  ...Object.values(settingsActions),
  ...Object.values(exerciseActions),
  ...Object.values(patientRecordTemplateActions),
  ...Object.values(defaultViewActions),
]);

/**
 * For Admin and Führung only (Backlog 02), whatever a test file declares: the
 * Stammdaten, creating, closing and reopening an Rahmeneinsatz, Ansichtslinks,
 * Traccar, the Zuweisung of Mitarbeit, the settings and Ablage of the
 * Patientenprotokoll, the UHS-Bereiche, deploying and releasing vehicles (also
 * adding them to and removing them from an Einzeleinsatz),
 * reopening an Einsatz, the Dashboards and the Helfer (Spezifikation 24).
 */
const LEAD_ONLY: ReadonlySet<unknown> = new Set([
  ...Object.values(masterDataActions),
  ...Object.values(helferActions),
  ...Object.values(registrationActions),
  ...Object.values(assignmentActions),
  ...Object.values(createActions),
  ...Object.values(lifecycleActions),
  ...Object.values(viewLinkActions),
  ...Object.values(traccarActions),
  ...Object.values(memberActions),
  ...Object.values(patientActions),
  ...Object.values(uhsSectionActions),
  vehicleActions.deployVehicleAction,
  vehicleActions.deployForeignVehicleAction,
  vehicleActions.releaseVehicleAction,
  vehicleActions.addVehicleToSingleIncidentAction,
  vehicleActions.removeVehicleFromSingleIncidentAction,
  incidentActions.reopenIncidentAction,
  ...Object.values(dashboardActions),
]);

/**
 * What every signed-in role of the full application may call: its own account
 * and the address search of the Lagekarte without Rahmeneinsatz.
 */
const FOR_EVERY_ROLE: ReadonlySet<unknown> = new Set([
  ...Object.values(accountActions),
  ...Object.values(startActions),
]);

/** What Helfer may call outside „Mein Dienst“: their own account. */
const FOR_HELFER: ReadonlySet<unknown> = new Set(Object.values(accountActions));

/**
 * Registers tests that every export of `module` sends an anonymous caller to
 * the login, Einsatzleiter mobil to its own page, a Funktionskonto (Spez. 24)
 * to its device page and Helfer (except to their
 * own account) to „Mein Dienst“, except those declared
 * `public`; that every export declared `adminOnly` sends Führung and
 * Mitarbeit to the overview, every one declared `leadOnly` sends Mitarbeit
 * there, and every other one sends Mitarbeit there unless it is assigned to
 * the Rahmeneinsatz, which a call without arguments never names. Each export is
 * called without arguments: every action checks the caller before its input.
 */
export function expectEveryActionRequiresLogin(
  module: ActionModule,
  options: {
    public?: string[];
    adminOnly?: string[];
    leadOnly?: string[];
    actAs: ActAs;
  },
): void {
  const { public: open = [], adminOnly = [], leadOnly = [], actAs } = options;
  const actions = exportedActions(module);
  const names = actions.map(([name]) => name);

  describe("login required", () => {
    it("declares only exports of the module public, admin-only or lead-only", () => {
      expect(
        [...open, ...adminOnly, ...leadOnly].filter((n) => !names.includes(n)),
      ).toEqual([]);
    });

    it("declares every admin-only export admin-only", () => {
      const undeclared = actions
        .filter(
          ([name, action]) =>
            ADMIN_ONLY.has(action) && !adminOnly.includes(name),
        )
        .map(([name]) => name);
      expect(undeclared).toEqual([]);
    });

    it("declares every lead-only export lead-only", () => {
      const undeclared = actions
        .filter(
          ([name, action]) => LEAD_ONLY.has(action) && !leadOnly.includes(name),
        )
        .map(([name]) => name);
      expect(undeclared).toEqual([]);
    });

    it("declares no export both public and admin-only", () => {
      expect(open.filter((name) => adminOnly.includes(name))).toEqual([]);
    });

    for (const [name, action] of actions) {
      if (open.includes(name)) continue;
      describe(name, () => {
        it("sends an anonymous caller to the login", async () => {
          await actAs("anonymous");
          await expect(action()).rejects.toMatchObject({
            redirectTo: "/login",
          });
        });

        it("sends Einsatzleiter mobil to its own page", async () => {
          await actAs("einsatzleiter_mobil");
          await expect(action()).rejects.toMatchObject({ redirectTo: "/m" });
        });

        it("sends a Funktionskonto to its device page", async () => {
          await actAs("funktion");
          await expect(action()).rejects.toMatchObject({
            redirectTo: "/geraet",
          });
        });

        if (!FOR_HELFER.has(action)) {
          it("sends Helfer to Mein Dienst", async () => {
            await actAs("helfer");
            await expect(action()).rejects.toMatchObject({ redirectTo: "/h" });
          });
        }

        const refused: Role[] = adminOnly.includes(name)
          ? ["fuehrung", "mitarbeit"]
          : FOR_EVERY_ROLE.has(action)
            ? []
            : ["mitarbeit"];
        for (const role of refused) {
          it(`sends ${role} to the overview`, async () => {
            await actAs(role);
            await expect(action()).rejects.toMatchObject({
              redirectTo: "/uebersicht",
            });
          });
        }
      });
    }
  });
}

/**
 * Registers tests that every export of `module` – a module of „Mein Dienst“
 * (Spezifikation 24) under `src/app/h/` – belongs to Helfer alone: an
 * anonymous caller goes to the login, Einsatzleiter mobil to its own page and
 * every other role to the start page. Each export is called without
 * arguments: every action checks the caller before its input.
 */
export function expectEveryActionRequiresHelfer(
  module: ActionModule,
  options: { actAs: ActAs },
): void {
  const { actAs } = options;
  describe("Helfer required", () => {
    for (const [name, action] of exportedActions(module)) {
      describe(name, () => {
        it("sends an anonymous caller to the login", async () => {
          await actAs("anonymous");
          await expect(action()).rejects.toMatchObject({
            redirectTo: "/login",
          });
        });

        it("sends Einsatzleiter mobil to its own page", async () => {
          await actAs("einsatzleiter_mobil");
          await expect(action()).rejects.toMatchObject({ redirectTo: "/m" });
        });

        for (const role of ["admin", "fuehrung", "mitarbeit"] as const) {
          it(`sends ${role} to the start page`, async () => {
            await actAs(role);
            await expect(action()).rejects.toMatchObject({ redirectTo: "/" });
          });
        }

        it("sends a Funktionskonto to its device page", async () => {
          await actAs("funktion");
          await expect(action()).rejects.toMatchObject({
            redirectTo: "/geraet",
          });
        });
      });
    }
  });
}

/**
 * Registers tests that every export of `module` – a module of „Mein Dienst“
 * under `src/app/h/` – belongs to Helfer, Führung and Admin: an anonymous
 * caller goes to the login, Einsatzleiter mobil to its own page, a
 * Funktionskonto to its device page, Mitarbeit to the start page. Each
 * export is called without arguments: every action checks the caller before
 * its input.
 */
export function expectEveryActionRequiresMyService(
  module: ActionModule,
  options: { actAs: ActAs },
): void {
  const { actAs } = options;
  describe("Helfer, Führung or Admin required", () => {
    for (const [name, action] of exportedActions(module)) {
      describe(name, () => {
        it("sends an anonymous caller to the login", async () => {
          await actAs("anonymous");
          await expect(action()).rejects.toMatchObject({
            redirectTo: "/login",
          });
        });

        it("sends Einsatzleiter mobil to its own page", async () => {
          await actAs("einsatzleiter_mobil");
          await expect(action()).rejects.toMatchObject({ redirectTo: "/m" });
        });

        it("sends mitarbeit to the start page", async () => {
          await actAs("mitarbeit");
          await expect(action()).rejects.toMatchObject({ redirectTo: "/" });
        });

        it("sends a Funktionskonto to its device page", async () => {
          await actAs("funktion");
          await expect(action()).rejects.toMatchObject({
            redirectTo: "/geraet",
          });
        });
      });
    }
  });
}

/**
 * Registers tests that every export of `module` – a module of the Raumgerät
 * (Spezifikation 19) under `src/app/raum/` – answers a caller without a
 * signed-in Raumgerät with `ROOM_SIGNED_OUT`, except those declared `public`.
 * `signOut` drops the Raumgerät of the test file's cookie state; a user session
 * does not count. Each export is called without arguments: every action checks
 * the Raumgerät before its input.
 */
export function expectEveryActionRequiresRoomDevice(
  module: ActionModule,
  options: { public?: string[]; signOut: () => Promise<void> },
): void {
  const { public: open = [], signOut } = options;
  const actions = exportedActions(module);
  const names = actions.map(([name]) => name);

  describe("Raumgerät required", () => {
    it("declares only exports of the module public", () => {
      expect(open.filter((n) => !names.includes(n))).toEqual([]);
    });

    for (const [name, action] of actions) {
      if (open.includes(name)) continue;
      it(`answers ${name} without a Raumgerät that it is signed out`, async () => {
        await signOut();
        expect(await action()).toEqual({ error: ROOM_SIGNED_OUT });
      });
    }
  });
}

/**
 * Registers tests that every export of `module` – a module of the UHS- or
 * Helfergerät (Spezifikation 20) under `src/app/patienten/` – answers a
 * caller without a signed-in device with `PATIENT_DEVICE_SIGNED_OUT`, except
 * those declared `public`. `signOut` drops the device of the test file's
 * cookie state; a user session or a Raumgerät does not count. Each export is
 * called without arguments: every action checks the device before its input.
 */
export function expectEveryActionRequiresPatientDevice(
  module: ActionModule,
  options: { public?: string[]; signOut: () => Promise<void> },
): void {
  const { public: open = [], signOut } = options;
  const actions = exportedActions(module);
  const names = actions.map(([name]) => name);

  describe("UHS- oder Helfergerät required", () => {
    it("declares only exports of the module public", () => {
      expect(open.filter((n) => !names.includes(n))).toEqual([]);
    });

    for (const [name, action] of actions) {
      if (open.includes(name)) continue;
      it(`answers ${name} without a device that it is signed out`, async () => {
        await signOut();
        expect(await action()).toEqual({ error: PATIENT_DEVICE_SIGNED_OUT });
      });
    }
  });
}

/**
 * Registers tests that `table` names exactly the exports of `module`, and that
 * each of its bad calls, made by an admin against {@link oneOfEach}, gets its
 * answer and changes no row and no uploaded file. `prepare` runs after the
 * fixture is made and before the snapshot, e.g. to sign in a Raumgerät.
 */
export function expectBadCallsRejected(
  module: ActionModule,
  table: BadCalls,
  options: {
    db: () => Db;
    actAs: ActAs;
    prepare?: (fixture: Fixture) => Promise<void>;
  },
): void {
  const { db, actAs, prepare } = options;
  const actions = exportedActions(module);

  describe("the table of bad calls", () => {
    it("names every export of the module, and nothing else", () => {
      expect(Object.keys(table).toSorted()).toEqual(
        actions.map(([name]) => name).toSorted(),
      );
    });

    it("says an action takes no input only when it has no parameters", () => {
      const mislabelled = actions
        .filter(
          ([name, action]) =>
            action.length > 0 && table[name] === "takes no input",
        )
        .map(([name]) => name);
      expect(mislabelled).toEqual([]);
    });

    it("gives every action that takes input at least one bad call", () => {
      const withoutCalls = Object.entries(table)
        .filter(([, calls]) => calls.length === 0)
        .map(([name]) => name);
      expect(withoutCalls).toEqual([]);
    });
  });

  describe("bad calls", () => {
    const uploadsDir = uploadsDirPerTest();
    beforeEach(() => actAs("admin"));

    for (const [name, calls] of Object.entries(table)) {
      if (calls === "takes no input") continue;
      for (const { what, answer, call } of calls) {
        it(`rejects ${name} with ${what} and stores nothing`, async () => {
          const fixture = await oneOfEach(db());
          await prepare?.(fixture);
          const before = await snapshotDbAndUploads(db(), uploadsDir());

          expect(await call(fixture)).toMatchObject(answer as object);

          expect(await snapshotDbAndUploads(db(), uploadsDir())).toEqual(
            before,
          );
        });
      }
    }
  });
}

/** A call with an object of Rahmeneinsatz A under the Rahmeneinsatz-ID of Rahmeneinsatz B. */
export interface ForeignCall {
  error: string;
  call: (
    objectsOfA: MapObjects,
    frameOperationIdOfB: string,
  ) => Promise<unknown>;
}

/**
 * Per export its call with another Rahmeneinsatz's object, or why it has none: it
 * takes only the Rahmeneinsatz-ID, no Rahmeneinsatz-ID, or besides it only objects of
 * the Stammdaten, which belong to no Rahmeneinsatz, or a Registrierung of a
 * Helfer, which {@link oneOfEachIn} does not make: its test file then tests
 * the call with another Rahmeneinsatz's Registrierung itself.
 */
export type ForeignCalls = Record<
  string,
  | ForeignCall
  | "takes only the Rahmeneinsatz-ID"
  | "takes no Rahmeneinsatz-ID"
  | "takes the Rahmeneinsatz-ID and Stammdaten"
  | "takes a Registrierung, tested with another Rahmeneinsatz in its own file"
>;

/**
 * Registers tests that `table` names exactly the exports of `module`, and that
 * each of its calls, made by a signed-in user with the objects of one Rahmeneinsatz
 * ({@link oneOfEachIn}) and the Rahmeneinsatz-ID of another, gets its error and
 * changes no row and no uploaded file, while the same call under the first
 * Rahmeneinsatz's own ID is accepted, so a call that names the wrong kind of object
 * cannot pass. `nothingElseHappened` adds a check of the test file's own, run
 * after each rejected call.
 */
export function expectForeignObjectsRejected(
  module: ActionModule,
  table: ForeignCalls,
  options: {
    db: () => Db;
    actAs: ActAs;
    nothingElseHappened?: () => void | Promise<void>;
  },
): void {
  const { db, actAs, nothingElseHappened } = options;
  const actions = exportedActions(module);

  describe("the table of calls with another Rahmeneinsatz's object", () => {
    it("names every export of the module, and nothing else", () => {
      expect(Object.keys(table).toSorted()).toEqual(
        actions.map(([name]) => name).toSorted(),
      );
    });
  });

  const calls = Object.entries(table).filter(
    (entry): entry is [string, ForeignCall] => typeof entry[1] !== "string",
  );
  if (calls.length === 0) return;

  describe("calls with another Rahmeneinsatz's object", () => {
    const uploadsDir = uploadsDirPerTest();
    beforeEach(() => actAs("fuehrung"));

    for (const [name, entry] of calls) {
      it(`rejects ${name} with an object of another Rahmeneinsatz and changes nothing`, async () => {
        const a = await insertFrameOperation(db(), {
          name: "A",
          description: null,
        });
        const b = await insertFrameOperation(db(), {
          name: "B",
          description: null,
        });
        const objects = await oneOfEachIn(db(), a.id);
        const before = await snapshotDbAndUploads(db(), uploadsDir());

        expect(await entry.call(objects, b.id)).toEqual({ error: entry.error });

        expect(await snapshotDbAndUploads(db(), uploadsDir())).toEqual(before);
        await nothingElseHappened?.();
        expect(await entry.call(objects, a.id)).not.toHaveProperty("error");
      });
    }
  });

  describe("calls by Mitarbeit", () => {
    const uploadsDir = uploadsDirPerTest();

    for (const [name, entry] of calls) {
      const leadOnly = LEAD_ONLY.has(module[name]);
      it(`refuses ${name} to Mitarbeit outside its Rahmeneinsatz${leadOnly ? " and inside" : ", accepts it inside"}`, async () => {
        const a = await insertFrameOperation(db(), {
          name: "A",
          description: null,
        });
        const objects = await oneOfEachIn(db(), a.id);
        await actAs("mitarbeit");
        const before = await snapshotDbAndUploads(db(), uploadsDir());

        await expect(entry.call(objects, a.id)).rejects.toMatchObject({
          redirectTo: "/uebersicht",
        });
        expect(await snapshotDbAndUploads(db(), uploadsDir())).toEqual(before);

        await assignMember(db(), a.id, await newestMitarbeit(db()), "lead");
        if (leadOnly) {
          await expect(entry.call(objects, a.id)).rejects.toMatchObject({
            redirectTo: "/uebersicht",
          });
        } else {
          expect(await entry.call(objects, a.id)).not.toHaveProperty("error");
        }
      });
    }
  });
}

/** The Mitarbeit `actAs("mitarbeit")` just signed in. */
async function newestMitarbeit(db: Db): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'mitarbeit'
      ORDER BY created_at DESC, id LIMIT 1`,
  );
  return rows[0].id;
}

type ServerAction = () => Promise<unknown>;

function exportedActions(module: ActionModule): [string, ServerAction][] {
  return Object.entries(module).filter(
    (entry): entry is [string, ServerAction] => typeof entry[1] === "function",
  );
}
