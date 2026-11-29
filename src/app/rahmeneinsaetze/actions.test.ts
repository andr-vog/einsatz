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

import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import {
  type ActAs,
  expectBadCallsRejected,
  expectEveryActionRequiresLogin,
} from "@/test/action-checks";
import {
  aFile,
  type Bad,
  form,
  INVALID_FORM_DATA,
  rejects,
  text,
  tooLong,
} from "@/test/bad-calls/bad-call";
import { freshDb } from "@/test/db";
import { signIn } from "@/test/sign-in";
import * as actions from "./actions";

const { createFrameOperationAction } = actions;

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  await actAs("fuehrung");
});

expectEveryActionRequiresLogin(actions, {
  actAs,
  leadOnly: ["createFrameOperationAction"],
});

expectBadCallsRejected(
  actions,
  {
    createFrameOperationAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        createFrameOperationAction({}, "name=x" as Bad),
      ),
      rejects(
        "a Bezeichnung as a file",
        "Die Bezeichnung muss Text sein.",
        () => createFrameOperationAction({}, form({ name: aFile() })),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), () =>
        createFrameOperationAction({}, form({ name: text(201) })),
      ),
      rejects(
        "a Beschreibung as a file",
        "Die Beschreibung muss Text sein.",
        () =>
          createFrameOperationAction(
            {},
            form({ name: "Lage", description: aFile() }),
          ),
      ),
      rejects(
        "a Beschreibung of 2,001",
        tooLong("Die Beschreibung", "2.000"),
        () =>
          createFrameOperationAction(
            {},
            form({ name: "Lage", description: text(2001) }),
          ),
      ),
    ],
  },
  { db: () => db, actAs },
);

describe("createFrameOperationAction", () => {
  it("stores a Bezeichnung of 200 and a Beschreibung of 2,000 characters, trimmed, and opens the Rahmeneinsatz", async () => {
    const name = text(200);
    const description = text(2000);

    const redirect = await createFrameOperationAction(
      {},
      form({ name: ` ${name} `, description: ` ${description}\n` }),
    ).catch((error: { redirectTo?: string }) => error.redirectTo);

    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({ name, description });
    expect(redirect).toBe(`/rahmeneinsaetze/${frameOperation.id}`);
  });
});
