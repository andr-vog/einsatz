import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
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
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresAdmin } from "@/test/page-checks";
import { signIn, signInWithSecondFactor } from "@/test/sign-in";
import ExercisesPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresAdmin(ExercisesPage, { actAs });

describe("ExercisesPage", () => {
  // Die Props des Panels, so wie sie zum Browser gehen.
  const panel = async () => {
    const page = (await ExercisesPage()) as {
      props: { children: { props: { children: unknown[] } } };
    };
    return (
      page.props.children.props.children.find(
        (child) =>
          (child as { props?: { exercises?: unknown } })?.props?.exercises !==
          undefined,
      ) as {
        props: {
          exercises: { name: string; number: string }[];
          candidates: unknown[];
          mayEdit: boolean;
        };
      }
    ).props;
  };

  it("lists the exercises, not the real Rahmeneinsätze, and lets a session with a second factor change them", async () => {
    const exercise = await createFrameOperation(db, {
      name: "Übung",
      exercise: true,
    });
    await createFrameOperation(db, { name: "Echt" });
    state.token = await signInWithSecondFactor(db, "admin");
    const props = await panel();
    expect(props.exercises).toEqual([
      expect.objectContaining({ name: "Übung", number: exercise.number }),
    ]);
    expect(props.candidates).toEqual([]);
    expect(props.mayEdit).toBe(true);
  });

  it("offers no changes to a session without a second factor", async () => {
    await actAs("admin");
    expect((await panel()).mayEdit).toBe(false);
  });
});
