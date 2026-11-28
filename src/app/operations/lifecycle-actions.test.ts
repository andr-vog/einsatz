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

import { storeOverlayImage } from "@/server/image-overlays/image-storage";
import { createOperation } from "@/server/operations/create-operation";
import { closeOperation } from "@/server/operations/operation-lifecycle";
import { getOperation } from "@/server/operations/operations";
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
import { signIn } from "@/test/sign-in";
import { uploadsDirPerTest } from "@/test/uploads-dir";
import * as actions from "./lifecycle-actions";

const { closeOperationAction, reopenOperationAction } = actions;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous" ? undefined : await signIn(state.db as Db, caller);
};

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["closeOperationAction", "reopenOperationAction"],
});

it("offers no way to delete an Einsatz", () => {
  expect(Object.keys(actions).filter((name) => /delete/i.test(name))).toEqual(
    [],
  );
});

expectBadCallsRejected(
  actions,
  {
    closeOperationAction: [
      rejects("a non-UUID Einsatz-ID", INVALID_ID, () =>
        closeOperationAction(NOT_A_UUID),
      ),
      rejects("an Einsatz-ID as a number", INVALID_ID, () =>
        closeOperationAction(7 as Bad),
      ),
    ],
    reopenOperationAction: [
      rejects("a non-UUID Einsatz-ID", INVALID_ID, () =>
        reopenOperationAction(NOT_A_UUID),
      ),
      rejects("an Einsatz-ID of null", INVALID_ID, () =>
        reopenOperationAction(null as Bad),
      ),
    ],
  },
  { db: () => state.db as Db, actAs },
);

async function operationWithUpload(status: "active" | "closed") {
  const db = state.db as Db;
  const op = await createOperation(db, { name: "Hochwasser" });
  await storeOverlayImage(op.id, Buffer.from("plan"));
  if (status === "closed") await closeOperation(db, op.id);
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
  ["closeOperationAction", closeOperationAction, "active", "closed"],
  ["reopenOperationAction", reopenOperationAction, "closed", "active"],
] as const)("%s", (_, changeStatus, from, to) => {
  it("changes the status, refreshes the Einsatz and the overview, and notifies the Einsatz's clients", async () => {
    await actAs("fuehrung");
    const op = await operationWithUpload(from);
    const { result, events } = await liveEventsFor(op.id, () =>
      changeStatus(op.id),
    );

    expect(result).toEqual({});

    expect(await getOperation(state.db as Db, op.id)).toMatchObject({
      status: to,
    });
    expect(state.revalidatedPaths).toEqual(
      expect.arrayContaining([`/operations/${op.id}`, "/operations"]),
    );
    expect(events).toBe(1);
  });
});
