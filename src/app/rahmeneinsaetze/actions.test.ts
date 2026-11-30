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
import { listFrameOperations } from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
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
import { signIn, signInAs } from "@/test/sign-in";
import * as actions from "./actions";

const { createFrameOperationAction, prepareFrameOperationAction } = actions;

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
  leadOnly: ["createFrameOperationAction", "prepareFrameOperationAction"],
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
    prepareFrameOperationAction: [
      rejects("no FormData", INVALID_FORM_DATA, () =>
        prepareFrameOperationAction({}, "name=x" as Bad),
      ),
      rejects(
        "a Bezeichnung as a file",
        "Die Bezeichnung muss Text sein.",
        () => prepareFrameOperationAction({}, form({ name: aFile() })),
      ),
      rejects("a Bezeichnung of 201", tooLong("Die Bezeichnung", "200"), () =>
        prepareFrameOperationAction({}, form({ name: text(201) })),
      ),
      rejects(
        "a Beschreibung of 2,001",
        tooLong("Die Beschreibung", "2.000"),
        () =>
          prepareFrameOperationAction(
            {},
            form({ name: "Lage", description: text(2001) }),
          ),
      ),
      rejects(
        "a geplanter Beginn as a file",
        "Der geplante Beginn muss Text sein.",
        () =>
          prepareFrameOperationAction(
            {},
            form({ name: "Lage", plannedStart: aFile() }),
          ),
      ),
      rejects(
        "a geplanter Beginn that is no date",
        "Der geplante Beginn ist ungültig.",
        () =>
          prepareFrameOperationAction(
            {},
            form({ name: "Lage", plannedStart: "morgen früh" }),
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

describe("prepareFrameOperationAction", () => {
  it("prepares a Dienst with its geplanter Beginn on the Berlin clock and opens it", async () => {
    state.token = await signInAs(db, "chefin", "fuehrung");
    const redirect = await prepareFrameOperationAction(
      {},
      form({
        name: " Weihnachtsmarkt ",
        description: "Sanitätsdienst",
        plannedStart: "2026-12-05T08:00",
      }),
    ).catch((error: { redirectTo?: string }) => error.redirectTo);

    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({
      name: "Weihnachtsmarkt",
      description: "Sanitätsdienst",
      status: "planned",
      plannedStart: new Date("2026-12-05T07:00:00Z"),
    });
    expect(redirect).toBe(`/rahmeneinsaetze/${frameOperation.id}`);
    expect(await listEntries(db, frameOperation.id)).toEqual([]);
    expect(await listLogEntries(db, frameOperation.id)).toMatchObject([
      { kind: "dienst-vorbereitet", actor: "chefin" },
    ]);
  });

  it("prepares a Dienst without a geplanter Beginn", async () => {
    await prepareFrameOperationAction(
      {},
      form({ name: "Weihnachtsmarkt" }),
    ).catch(() => {});
    const [frameOperation] = await listFrameOperations(db);
    expect(frameOperation).toMatchObject({
      status: "planned",
      plannedStart: null,
    });
  });
});
