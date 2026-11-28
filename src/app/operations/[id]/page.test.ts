import { randomUUID } from "node:crypto";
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
  notFound: () => {
    throw Object.assign(new Error("NEXT_NOT_FOUND"), { notFound: true });
  },
}));

import { assignMember } from "@/server/auth/operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { insertOperation } from "@/server/operations/operations";
import { createViewLink } from "@/server/viewlinks/view-links";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import LageansichtPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(LageansichtPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: randomUUID() }) }),
  refuses: ["mitarbeit"],
});

describe("Lageansicht page", () => {
  it("is not found for an id that is not a UUID", async () => {
    await actAs("fuehrung");

    await expect(
      LageansichtPage({ params: Promise.resolve({ id: "marker-icon.png" }) }),
    ).rejects.toMatchObject({ notFound: true });
  });

  it("shows Führung the Ansichtslinks and the Zuweisung", async () => {
    const op = await insertOperation(db, { name: "Lage", description: null });
    await createViewLink(db, { operationId: op.id, label: "Leitstelle" });
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.canShare).toBe(true);
    expect(props.viewLinks).toHaveLength(1);
    expect(props.members).toMatchObject({
      members: [],
      assignable: [],
      readOnly: false,
    });
  });

  it("shows the Zuweisungen of a closed Einsatz read only", async () => {
    const op = await insertOperation(db, { name: "Lage", description: null });
    await db.query("UPDATE operations SET status = 'closed' WHERE id = $1", [
      op.id,
    ]);
    await actAs("fuehrung");

    const { props } = await visit(op.id);

    expect(props.members).toMatchObject({ readOnly: true });
  });

  it("lets an assigned Mitarbeit in, without Ansichtslinks, Traccar or Zuweisung", async () => {
    const op = await insertOperation(db, { name: "Lage", description: null });
    await createViewLink(db, { operationId: op.id, label: "Leitstelle" });
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me!.id, "anna");

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      canShare: false,
      viewLinks: [],
      members: null,
      traccar: null,
    });
  });
});

async function visit(id: string) {
  return (await LageansichtPage({ params: Promise.resolve({ id }) })) as {
    props: Record<string, unknown> & { viewLinks: unknown[] };
  };
}
