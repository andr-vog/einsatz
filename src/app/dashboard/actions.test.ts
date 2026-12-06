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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { INVALID_LAYOUT } from "@/dashboard/layout";
import {
  DASHBOARD_NOT_FOUND,
  getDashboard,
  listDashboards,
} from "@/server/dashboards/dashboards";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { setFrameOperationStatus } from "@/server/frame-operations/frame-operations";
import { getNote, NOTE_MAX } from "@/server/notes/frame-operation-notes";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import { type Bad, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const {
  createDashboardAction,
  saveDashboardAction,
  deleteDashboardAction,
  saveNoteAction,
} = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;
const standardId = async () => (await listDashboards(db()))[0].id;
const ONE_CLOCK = {
  widgets: [{ id: "uhr-1", kind: "uhr", x: 0, y: 0, w: 4, h: 2 }],
};
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  leadOnly: [
    "createDashboardAction",
    "saveDashboardAction",
    "deleteDashboardAction",
    "saveNoteAction",
  ],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    createDashboardAction: [
      rejects("a blank name", "Der Name darf nicht leer sein.", () =>
        createDashboardAction(" ", null),
      ),
      rejects("a name that is no text", "Der Name muss Text sein.", () =>
        createDashboardAction(7 as Bad, null),
      ),
      rejects("an unknown dashboard to copy", DASHBOARD_NOT_FOUND, () =>
        createDashboardAction("Wand", UNKNOWN),
      ),
    ],
    saveDashboardAction: [
      rejects("an invalid layout", INVALID_LAYOUT, async () =>
        saveDashboardAction(await standardId(), "Standard", {
          widgets: [{ kind: "x" }],
        }),
      ),
      rejects("an unknown dashboard", DASHBOARD_NOT_FOUND, () =>
        saveDashboardAction(UNKNOWN, "Wand", ONE_CLOCK),
      ),
      rejects("a non-UUID ID", DASHBOARD_NOT_FOUND, () =>
        saveDashboardAction("x", "Wand", ONE_CLOCK),
      ),
    ],
    deleteDashboardAction: [
      rejects(
        "the Standard dashboard",
        "Das Dashboard „Standard“ lässt sich nicht löschen.",
        async () => deleteDashboardAction(await standardId()),
      ),
      rejects("an unknown dashboard", DASHBOARD_NOT_FOUND, () =>
        deleteDashboardAction(UNKNOWN),
      ),
    ],
    saveNoteAction: [
      rejects(
        "a too long note",
        `Die Notiz darf höchstens ${NOTE_MAX} Zeichen haben.`,
        (f) => saveNoteAction(f.frameOperationId, "x".repeat(NOTE_MAX + 1)),
      ),
      rejects("a note that is no text", "Ungültige Notiz.", (f) =>
        saveNoteAction(f.frameOperationId, 7 as Bad),
      ),
    ],
  },
  { db, actAs },
);

describe("dashboard actions", () => {
  it("lets Führung create, change and delete a dashboard", async () => {
    await actAs("fuehrung");
    const { id } = await createDashboardAction("Wand ELW", null);
    expect(id).toEqual(expect.any(String));
    expect(await saveDashboardAction(id as string, "Wand", ONE_CLOCK)).toEqual(
      {},
    );
    const saved = await getDashboard(db(), id as string);
    expect(saved?.name).toBe("Wand");
    expect(saved?.layout.widgets.map((w) => w.id)).toEqual(["uhr-1"]);
    expect(await deleteDashboardAction(id as string)).toEqual({});
    expect(await getDashboard(db(), id as string)).toBeNull();
  });

  it("reloads open Rahmeneinsätze, so their Dashboard-Fenster show the change", async () => {
    await actAs("admin");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const id = await standardId();
    const { events } = await liveEventsFor(op.id, () =>
      saveDashboardAction(id, "Standard", ONE_CLOCK),
    );
    expect(events).toBe(1);
  });
});

describe("saveNoteAction", () => {
  it("lets Führung set the note of a Rahmeneinsatz, logged and live", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    const { result, events } = await liveEventsFor(op.id, () =>
      saveNoteAction(op.id, "Kanal 1"),
    );
    expect(result).toEqual({});
    expect(events).toBe(1);
    expect((await getNote(db(), op.id))?.text).toBe("Kanal 1");
    expect((await listLogEntries(db(), op.id)).at(-1)?.kind).toBe(
      "notiz-geändert",
    );
  });

  it("refuses a closed Rahmeneinsatz", async () => {
    await actAs("admin");
    const op = await createFrameOperation(db(), { name: "Stadtlauf" });
    await setFrameOperationStatus(db(), op.id, "closed");
    expect(await saveNoteAction(op.id, "Kanal 1")).toEqual({
      error: "Der Rahmeneinsatz ist abgeschlossen.",
    });
  });
});
