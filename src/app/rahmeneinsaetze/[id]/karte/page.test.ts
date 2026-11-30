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

import { assignMember } from "@/server/auth/frame-operation-members";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import KartenfensterPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(KartenfensterPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ id: randomUUID() }) }),
  refuses: ["mitarbeit"],
});

const visit = async (id: string) =>
  (await KartenfensterPage({ params: Promise.resolve({ id }) })) as {
    props: Record<string, unknown>;
  };

describe("Kartenfenster page", () => {
  it("shows the Rahmeneinsatz as map window, with the data of the Lageansicht", async () => {
    await actAs("fuehrung");
    const op = await createFrameOperation(db, { name: "Stadtlauf" });

    const { props } = await visit(op.id);

    expect(props).toMatchObject({
      windowRole: "map",
      frameOperationId: op.id,
      frameOperationName: "Stadtlauf",
    });
  });

  it("is open to a Mitarbeit assigned to the Rahmeneinsatz", async () => {
    await actAs("mitarbeit");
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const me = await findUserBySessionToken(db, state.token as string);
    await assignMember(db, op.id, me?.id as string, "chef");

    expect((await visit(op.id)).props.windowRole).toBe("map");
  });

  it("is not found for an id that is not a UUID", async () => {
    await actAs("fuehrung");
    await expect(visit("karte.png")).rejects.toMatchObject({ notFound: true });
  });
});
