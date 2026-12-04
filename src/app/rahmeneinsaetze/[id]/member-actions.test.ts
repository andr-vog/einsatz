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

import { isMember } from "@/server/auth/frame-operation-members";
import { insertUser } from "@/server/auth/users";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import {
  INVALID_ID,
  idCalls,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./member-actions";

const { assignMemberAction, unassignMemberAction } = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["assignMemberAction", "unassignMemberAction"],
});

expectBadCallsRejected(
  actions,
  {
    assignMemberAction: [
      ...idCalls("userId", assignMemberAction),
      rejects(
        "a Nutzer who is no Mitarbeit",
        "Nur Nutzer mit der Rolle Mitarbeit lassen sich zuweisen.",
        (f) => assignMemberAction(f.frameOperationId, f.userId),
      ),
      rejects(
        "an unknown Rahmeneinsatz",
        "Rahmeneinsatz nicht gefunden.",
        (f) =>
          assignMemberAction("00000000-0000-0000-0000-000000000099", f.userId),
      ),
    ],
    unassignMemberAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, (f) =>
        unassignMemberAction(NOT_A_UUID, f.userId),
      ),
      rejects("a non-UUID Nutzer-ID", INVALID_ID, (f) =>
        unassignMemberAction(f.frameOperationId, NOT_A_UUID),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    assignMemberAction: "takes only the Rahmeneinsatz-ID",
    unassignMemberAction: "takes only the Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("member actions", () => {
  it("assigns and unassigns a Mitarbeit, records both and tells the open views", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const carla = await insertUser(db(), {
      username: "carla",
      passwordHash: "x",
      role: "mitarbeit",
    });

    const { events } = await liveEventsFor(op.id, async () => {
      expect(await assignMemberAction(op.id, carla.id)).toEqual({});
    });
    expect(events).toBe(1);
    expect(await isMember(db(), op.id, carla.id)).toBe(true);

    expect(await unassignMemberAction(op.id, carla.id)).toEqual({});
    expect(await isMember(db(), op.id, carla.id)).toBe(false);
    expect(
      (await listLogEntries(db(), op.id)).map((e) => [e.kind, e.actor]),
    ).toEqual([
      ["mitarbeit-zugewiesen", "anna"],
      ["mitarbeit-entzogen", "anna"],
    ]);
  });
});

describe("unassignMemberAction in a closed Rahmeneinsatz", () => {
  it("takes the Zuweisung back", async () => {
    state.token = await signInAs(db(), "anna", "fuehrung");
    const op = await insertFrameOperation(db(), {
      name: "Lage",
      description: null,
    });
    const carla = await insertUser(db(), {
      username: "carla",
      passwordHash: "x",
      role: "mitarbeit",
    });
    await assignMemberAction(op.id, carla.id);
    await db().query(
      "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
      [op.id],
    );

    expect(await unassignMemberAction(op.id, carla.id)).toEqual({});
    expect(await isMember(db(), op.id, carla.id)).toBe(false);
    expect(await assignMemberAction(op.id, carla.id)).toEqual({
      error: "Der Rahmeneinsatz ist abgeschlossen.",
    });
  });
});
