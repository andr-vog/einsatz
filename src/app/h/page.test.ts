import type { ReactElement } from "react";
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
import {
  createRegistrationCode,
  markPresent,
} from "@/server/helfer/registration";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageForHelfer } from "@/test/page-checks";
import { signInAs } from "@/test/sign-in";
import type { MyServiceProps } from "./MyService";
import MyServicePage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token =
    caller === "anonymous"
      ? undefined
      : await signInAs(db, `u-${caller}`, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageForHelfer(MyServicePage, { actAs });

describe("Mein Dienst", () => {
  it("shows the name and where the Helfer is present", async () => {
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const { code } = await createRegistrationCode(db, op.id, "chef");
    await actAs("helfer");
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE username = 'u-helfer'",
    );
    await markPresent(db, code, {
      id: rows[0].id,
      username: "u-helfer",
      role: "helfer",
    });

    const page = (await MyServicePage()) as ReactElement<MyServiceProps>;
    expect(page.props).toMatchObject({
      displayName: "Hanna Helfer",
      username: "u-helfer",
      present: [{ id: op.id, name: "Stadtlauf" }],
    });
  });
});
