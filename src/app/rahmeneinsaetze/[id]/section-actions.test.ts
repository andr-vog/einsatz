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

import { assignMember } from "@/server/auth/frame-operation-members";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { createSection, listSections } from "@/server/sections/sections";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import { NOT_A_UUID, rejects } from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./section-actions";

const { createSectionAction, renameSectionAction } = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};
const db = () => state.db as Db;

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
});

expectEveryActionRequiresLogin(actions, { actAs });

expectBadCallsRejected(
  actions,
  {
    createSectionAction: [
      rejects("a blank name", "Der Name darf nicht leer sein.", (f) =>
        createSectionAction(f.frameOperationId, " "),
      ),
      rejects(
        "the name of an existing Abschnitt",
        "Einen Abschnitt mit diesem Namen gibt es schon.",
        (f) => createSectionAction(f.frameOperationId, "nord"),
      ),
    ],
    renameSectionAction: [
      rejects("a non-UUID ID", "Abschnitt nicht gefunden.", () =>
        renameSectionAction(NOT_A_UUID, "Süd"),
      ),
      rejects("a blank name", "Der Name darf nicht leer sein.", (f) =>
        renameSectionAction(f.sectionId, ""),
      ),
    ],
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createSectionAction: "takes only the Rahmeneinsatz-ID",
    renameSectionAction: "takes no Rahmeneinsatz-ID",
  },
  { db, actAs },
);

describe("section actions", () => {
  it("let an assigned Mitarbeit create and rename an Abschnitt, telling the open views", async () => {
    state.token = await signInAs(db(), "carla", "mitarbeit");
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const [carla] = (
      await db().query<{ id: string }>(
        "SELECT id FROM users WHERE username = 'carla'",
      )
    ).rows;
    await assignMember(db(), op.id, carla.id, "anna");

    const { result, events } = await liveEventsFor(op.id, () =>
      createSectionAction(op.id, "Nord"),
    );
    expect(result).toEqual({});
    expect(events).toBe(1);
    const [section] = await listSections(db(), op.id);

    expect(await renameSectionAction(section.id, "Nordost")).toEqual({});
    expect(
      (await listLogEntries(db(), op.id)).map((e) => [e.text, e.actor]),
    ).toEqual(
      expect.arrayContaining([
        ["Abschnitt „Nord“ angelegt", "carla"],
        ["Abschnitt „Nord“ umbenannt in „Nordost“", "carla"],
      ]),
    );
  });

  it("refuses Mitarbeit an Abschnitt of a Rahmeneinsatz it is not assigned to", async () => {
    const op = await insertFrameOperation(db(), {
      name: "Marathon",
      description: null,
    });
    const section = await createSection(db(), {
      frameOperationId: op.id,
      name: "Nord",
      actor: "anna",
    });
    await actAs("mitarbeit");

    await expect(renameSectionAction(section.id, "Süd")).rejects.toMatchObject({
      redirectTo: "/rahmeneinsaetze",
    });
    expect((await listSections(db(), op.id)).map((s) => s.name)).toEqual([
      "Nord",
    ]);
  });
});
