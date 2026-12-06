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
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));

import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import * as actions from "./actions";

const { deleteExerciseAction, markAsExerciseAction } = actions;

let db: Db;

// Admins melden sich hier mit zweitem Faktor an, wie es für sie Pflicht ist.
const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : caller === "admin"
        ? await signInWithSecondFactor(db, caller)
        : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  vi.stubEnv("PATIENT_DATABASE_URL", "");
  return () => vi.unstubAllEnvs();
});

expectEveryActionRequiresLogin(actions, {
  adminOnly: ["deleteExerciseAction", "markAsExerciseAction"],
  actAs,
});

expectBadCallsRejected(
  actions,
  {
    deleteExerciseAction: [
      rejects("an ID that is no UUID", INVALID_ID, () =>
        deleteExerciseAction(NOT_A_UUID, "T-2026-001"),
      ),
      rejects(
        "a real Rahmeneinsatz",
        "Nur Übungen lassen sich löschen.",
        (fixture) => deleteExerciseAction(fixture.frameOperationId, "2026-001"),
      ),
    ],
    markAsExerciseAction: [
      rejects("an ID that is no UUID", INVALID_ID, () =>
        markAsExerciseAction(NOT_A_UUID),
      ),
      rejects(
        "a Rahmeneinsatz created after exercises existed",
        "Ob ein Rahmeneinsatz eine Übung ist, lässt sich nicht ändern.",
        (fixture) => markAsExerciseAction(fixture.frameOperationId),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("deleteExerciseAction", () => {
  it("deletes an exercise and notes it in the Systemprotokoll", async () => {
    const op = await createFrameOperation(db, {
      name: "Übung",
      exercise: true,
    });
    await actAs("admin");
    expect(await deleteExerciseAction(op.id, op.number)).toEqual({});
    expect(await getFrameOperation(db, op.id)).toBeNull();
    expect(
      (await listSystemLogEntries(db)).filter(
        (e) => e.kind === "übung-gelöscht",
      ),
    ).toHaveLength(1);
  });

  it("refuses an admin session without a second factor", async () => {
    const op = await createFrameOperation(db, {
      name: "Übung",
      exercise: true,
    });
    state.token = await signIn(db, "admin");
    expect(await deleteExerciseAction(op.id, op.number)).toEqual({
      error:
        "Übungen kennzeichnen und löschen nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.",
    });
    expect(await markAsExerciseAction(op.id)).toEqual({
      error:
        "Übungen kennzeichnen und löschen nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.",
    });
    expect(await getFrameOperation(db, op.id)).not.toBeNull();
  });
});
