import { beforeEach, vi } from "vitest";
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

import { describe, expect, it } from "vitest";
import { assignMember } from "@/server/auth/operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { insertOperation } from "@/server/operations/operations";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import OperationsPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(OperationsPage, { actAs });

/** Die Einsätze, die die Übersicht zeigt, und ob sie das Führen anbietet. */
async function overview() {
  const page = (await OperationsPage()) as {
    props: {
      children: { props: { operations: { name: string }[]; canLead: boolean } };
    };
  };
  const { operations, canLead } = page.props.children.props;
  return { names: operations.map((o) => o.name), canLead };
}

describe("OperationsPage", () => {
  it("shows Führung every Einsatz and offers to lead them", async () => {
    await insertOperation(db, { name: "A", description: null });
    await insertOperation(db, { name: "B", description: null });
    await actAs("fuehrung");
    expect(await overview()).toEqual({
      names: expect.arrayContaining(["A", "B"]),
      canLead: true,
    });
  });

  it("shows Mitarbeit only the Einsätze it is assigned to, without leading them", async () => {
    const a = await insertOperation(db, { name: "A", description: null });
    await insertOperation(db, { name: "B", description: null });
    await actAs("mitarbeit");
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, a.id, me!.id, "anna");

    expect(await overview()).toEqual({ names: ["A"], canLead: false });
  });
});
