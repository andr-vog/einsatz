import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  token: undefined as string | undefined,
  revalidatedPaths: [] as string[],
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => state.revalidatedPaths.push(path),
}));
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

import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { storeOverlayImage } from "@/server/image-overlays/image-storage";
import { createIncident, listIncidents } from "@/server/incidents/incidents";
import { listEntries } from "@/server/journal/journal";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  type Bad,
  INVALID_ID,
  NOT_A_UUID,
  rejects,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { liveEventsFor } from "@/test/live-events";
import { signIn, signInAs } from "@/test/sign-in";
import { uploadsDirPerTest } from "@/test/uploads-dir";
import * as actions from "./lifecycle-actions";

const {
  closeFrameOperationAction,
  markNotConductedAction,
  openPreparedFrameOperationAction,
  reopenFrameOperationAction,
} = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: [
    "closeFrameOperationAction",
    "reopenFrameOperationAction",
    "openPreparedFrameOperationAction",
    "markNotConductedAction",
  ],
});

it("offers no way to delete an Rahmeneinsatz", () => {
  expect(Object.keys(actions).filter((name) => /delete/i.test(name))).toEqual(
    [],
  );
});

expectBadCallsRejected(
  actions,
  {
    closeFrameOperationAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        closeFrameOperationAction(NOT_A_UUID),
      ),
      rejects("an Rahmeneinsatz-ID as a number", INVALID_ID, () =>
        closeFrameOperationAction(7 as Bad),
      ),
    ],
    reopenFrameOperationAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        reopenFrameOperationAction(NOT_A_UUID),
      ),
      rejects("an Rahmeneinsatz-ID of null", INVALID_ID, () =>
        reopenFrameOperationAction(null as Bad),
      ),
    ],
    openPreparedFrameOperationAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        openPreparedFrameOperationAction(NOT_A_UUID),
      ),
    ],
    markNotConductedAction: [
      rejects("a non-UUID Rahmeneinsatz-ID", INVALID_ID, () =>
        markNotConductedAction(NOT_A_UUID),
      ),
    ],
  },
  { db: () => state.db as Db, actAs },
);

async function frameOperationWithUpload(status: "active" | "closed") {
  const db = state.db as Db;
  const op = await createFrameOperation(db, { name: "Hochwasser" });
  await storeOverlayImage(op.id, Buffer.from("plan"));
  if (status === "closed") await closeFrameOperation(db, op.id);
  return op;
}

// Jeder Test bekommt ein eigenes Uploads-Verzeichnis.
uploadsDirPerTest();

beforeEach(async () => {
  state.db = await freshDb();
  state.token = undefined;
  state.revalidatedPaths = [];
});

describe.each([
  ["closeFrameOperationAction", closeFrameOperationAction, "active", "closed"],
  [
    "reopenFrameOperationAction",
    reopenFrameOperationAction,
    "closed",
    "active",
  ],
] as const)("%s", (_, changeStatus, from, to) => {
  it("changes the status, refreshes the Rahmeneinsatz and the overview, and notifies the Rahmeneinsatz's clients", async () => {
    await actAs("fuehrung");
    const op = await frameOperationWithUpload(from);
    const { result, events } = await liveEventsFor(op.id, () =>
      changeStatus(op.id),
    );

    expect(result).toEqual({});

    expect(await getFrameOperation(state.db as Db, op.id)).toMatchObject({
      status: to,
    });
    expect(state.revalidatedPaths).toEqual(
      expect.arrayContaining([`/rahmeneinsaetze/${op.id}`, "/rahmeneinsaetze"]),
    );
    expect(events).toBe(1);
  });
});

describe("closeFrameOperationAction with an open Einsatz", () => {
  it("closes the Einsatz too, in the name of the acting user", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const op = await frameOperationWithUpload("active");
    await createIncident(state.db as Db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });

    expect(await closeFrameOperationAction(op.id)).toEqual({});

    expect((await listIncidents(state.db as Db, op.id))[0]).toMatchObject({
      status: "closed",
      closedBy: "chefin",
    });
  });
});

describe.each([
  [
    "openPreparedFrameOperationAction",
    openPreparedFrameOperationAction,
    { status: "active", notConducted: false },
  ],
  [
    "markNotConductedAction",
    markNotConductedAction,
    { status: "closed", notConducted: true },
  ],
] as const)("%s", (_, change, after) => {
  it("changes the Vorbereitung, refreshes the Rahmeneinsatz and the overview, and notifies its clients", async () => {
    await actAs("fuehrung");
    const db = state.db as Db;
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    const { result, events } = await liveEventsFor(op.id, () => change(op.id));

    expect(result).toEqual({});
    expect(await getFrameOperation(db, op.id)).toMatchObject(after);
    expect(state.revalidatedPaths).toEqual(
      expect.arrayContaining([`/rahmeneinsaetze/${op.id}`, "/rahmeneinsaetze"]),
    );
    expect(events).toBe(1);
  });
});

describe("openPreparedFrameOperationAction", () => {
  it("writes „Dienst eröffnet“ in the name of the acting user", async () => {
    state.token = await signInAs(state.db as Db, "chefin", "fuehrung");
    const db = state.db as Db;
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await openPreparedFrameOperationAction(op.id);

    expect(await listEntries(db, op.id)).toMatchObject([
      { text: "Dienst eröffnet", author: "chefin" },
    ]);
  });
});
