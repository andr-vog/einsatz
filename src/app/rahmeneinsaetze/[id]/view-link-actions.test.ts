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

import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import {
  createViewLink,
  listViewLinks,
  resolveViewAccess,
} from "@/server/viewlinks/view-links";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
  expectForeignObjectsRejected,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  idCalls,
  NOT_A_UUID,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn } from "@/test/sign-in";
import * as actions from "./view-link-actions";

const { createViewLinkAction, revokeViewLinkAction } = actions;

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
  leadOnly: ["createViewLinkAction", "revokeViewLinkAction"],
});

expectBadCallsRejected(
  actions,
  {
    createViewLinkAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        createViewLinkAction(NOT_A_UUID, "Leitstelle", 24),
      ),
      rejects(
        "a Bezeichnung as a number",
        "Die Bezeichnung muss Text sein.",
        (f) => createViewLinkAction(f.frameOperationId, 7 as Bad, 24),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), (f) =>
        createViewLinkAction(f.frameOperationId, text(201), 24),
      ),
      ...[200, 0, 2.5, "24" as Bad].map((hours) =>
        rejects(
          `a Gültigkeit of ${JSON.stringify(hours)} hours`,
          "Ein Ansichtslink gilt 1 bis 168 Stunden.",
          (f) => createViewLinkAction(f.frameOperationId, "Leitstelle", hours),
        ),
      ),
    ],
    revokeViewLinkAction: idCalls("viewLinkId", revokeViewLinkAction),
  },
  { db, actAs },
);

expectForeignObjectsRejected(
  actions,
  {
    createViewLinkAction: "takes only the Rahmeneinsatz-ID",
    revokeViewLinkAction: {
      error: "Ansichtslink nicht gefunden.",
      call: (a, b) => revokeViewLinkAction(b, a.viewLinkId),
    },
  },
  { db, actAs },
);

async function aFrameOperation() {
  return insertFrameOperation(db(), { name: "Lage", description: null });
}

describe("createViewLinkAction", () => {
  beforeEach(() => actAs("fuehrung"));

  it("creates a named view link, answers with its token only, and tells open clients", async () => {
    const op = await aFrameOperation();

    const { result, events } = await liveEventsFor(op.id, () =>
      createViewLinkAction(op.id, "Leitstelle", 24),
    );

    const [link] = await listViewLinks(db(), op.id);
    expect(result).toEqual({ id: link.id, token: expect.any(String) });
    expect(await resolveViewAccess(db(), result.token ?? "")).toEqual({
      frameOperationId: op.id,
    });
    expect(events).toBe(1);
    expect(link).toMatchObject({
      label: "Leitstelle",
      createdBy: expect.any(String),
    });
    expect(link.expiresAt.getTime() - link.createdAt.getTime()).toBe(
      24 * 3_600_000,
    );
  });

  it("stores a Bezeichnung of 200 characters", async () => {
    const op = await aFrameOperation();
    const label = text(200);

    expect(await createViewLinkAction(op.id, label, 24)).not.toHaveProperty(
      "error",
    );

    const [link] = await listViewLinks(db(), op.id);
    expect(link.label).toBe(label);
  });
});

describe("revokeViewLinkAction", () => {
  beforeEach(() => actAs("fuehrung"));

  it("revokes the view link in the name of the signed-in user and tells open clients", async () => {
    const op = await aFrameOperation();
    const link = await createViewLink(db(), {
      frameOperationId: op.id,
      label: "Leitstelle",
    });

    const { result, events } = await liveEventsFor(op.id, () =>
      revokeViewLinkAction(op.id, link.id),
    );

    expect(result).toEqual({});
    expect(events).toBe(1);
    expect(await listViewLinks(db(), op.id)).toEqual([
      expect.objectContaining({ id: link.id, revokedBy: expect.any(String) }),
    ]);
    expect(await resolveViewAccess(db(), link.token)).toBeNull();
  });
});
