import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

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

import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { assignmentBoard } from "@/server/helfer/assignments";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { INVALID_ID, NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { aLeadAccount } from "@/test/patient-device";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./assignment-actions";

const { addPresentAction, assignAction, endAssignmentAction } = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

/** Das zuletzt angelegte Konto, das sich einteilen lässt: der Anrufer. */
const leadId = async () =>
  (
    await db().query<{ id: string }>(
      "SELECT id FROM users WHERE role IN ('fuehrung', 'mitarbeit') ORDER BY created_at DESC LIMIT 1",
    )
  ).rows[0].id;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["addPresentAction", "assignAction", "endAssignmentAction"],
});

const UNKNOWN = "00000000-0000-0000-0000-000000000099";

expectBadCallsRejected(
  actions,
  {
    assignAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        assignAction(NOT_A_UUID, {}),
      ),
      rejects("no Einteilung", "Ungültige Einteilung.", (f) =>
        assignAction(f.frameOperationId, null),
      ),
      rejects("an unknown Funktion", "Unbekannte Funktion.", (f) =>
        assignAction(f.frameOperationId, {
          userId: UNKNOWN,
          target: { place: "fuehrung" },
          function: "chef",
        }),
      ),
      rejects("a wrong Stärke", "Die Stärke ist F, UF oder E.", (f) =>
        assignAction(f.frameOperationId, {
          userId: UNKNOWN,
          target: { place: "fuehrung" },
          function: "einsatzleitung",
          strength: "X",
        }),
      ),
      rejects(
        "an unknown person",
        "Diese Person lässt sich nicht einteilen (deaktiviert oder ohne passende Rolle).",
        (f) =>
          assignAction(f.frameOperationId, {
            userId: UNKNOWN,
            target: { place: "fuehrung" },
            function: "einsatzleitung",
          }),
      ),
    ],
    endAssignmentAction: [
      rejects("a non-UUID person", INVALID_ID, (f) =>
        endAssignmentAction(f.frameOperationId, NOT_A_UUID, false),
      ),
      rejects("an unknown person", "Diese Person gibt es nicht.", (f) =>
        endAssignmentAction(f.frameOperationId, UNKNOWN, false),
      ),
    ],
    addPresentAction: [
      rejects("a non-UUID person", INVALID_ID, (f) =>
        addPresentAction(f.frameOperationId, NOT_A_UUID),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    assignAction: {
      error: "Das Fahrzeug ist nicht eingesetzt.",
      call: async (a, b) =>
        assignAction(b, {
          userId: await leadId(),
          target: { place: "fahrzeug", vehicleId: a.frameOperationVehicleId },
          function: "helfer",
        }),
    },
    endAssignmentAction: "takes the Rahmeneinsatz-ID and Stammdaten",
    addPresentAction: "takes the Rahmeneinsatz-ID and Stammdaten",
  },
  { db, actAs },
);

describe("assignment actions", () => {
  it("assigns, ends and tells the open views", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const anna = await leadId();

    const { events } = await liveEventsFor(op.id, async () => {
      expect(
        await assignAction(op.id, {
          userId: anna,
          target: { place: "fuehrung" },
          function: "einsatzleitung",
        }),
      ).toEqual({});
    });
    expect(events).toBe(1);
    expect((await assignmentBoard(db(), op.id)).fuehrung).toMatchObject([
      { username: "anna", strength: "F" },
    ]);

    expect(await endAssignmentAction(op.id, anna, true)).toEqual({});
    expect(await assignmentBoard(db(), op.id)).toMatchObject({
      fuehrung: [],
      present: [],
    });
    expect(await addPresentAction(op.id, anna)).toEqual({});
    expect(
      (await listLogEntries(db(), op.id)).map((e) => [e.kind, e.actor]),
    ).toEqual([
      ["helfer-eingeteilt", "anna"],
      ["einteilung-beendet", "anna"],
      ["anwesenheit-beendet", "anna"],
      ["helfer-anwesend", "anna"],
    ]);
  });

  it("lets the Einsatzleitung from the Einteilung assign in its own Rahmeneinsatz, not the Führungsassistenz", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const other = await insertFrameOperation(db(), {
      name: "Andere",
      description: null,
    });
    const lead = await aLeadAccount(db(), op.id, "einsatzleitung");
    const assistant = await aLeadAccount(db(), op.id, "fuehrungsassistenz", {
      name: "Max Muster",
    });
    state.token = lead.token;

    expect(
      await assignAction(op.id, {
        userId: assistant.userId,
        target: { place: "fuehrung" },
        function: "einsatzleitung",
      }),
    ).toEqual({});
    await expect(addPresentAction(other.id, lead.userId)).rejects.toMatchObject(
      { redirectTo: "/uebersicht" },
    );

    state.token = (
      await aLeadAccount(db(), op.id, "fuehrungsassistenz", {
        name: "Ina Iske",
      })
    ).token;
    await expect(
      endAssignmentAction(op.id, assistant.userId, false),
    ).rejects.toMatchObject({ redirectTo: "/uebersicht" });
  });
});
