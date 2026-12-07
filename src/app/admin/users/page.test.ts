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

import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresAdmin } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import UsersAdminPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresAdmin(UsersAdminPage, { actAs });

/** Alle `href` im Elementbaum der Seite (ohne zu rendern). */
function hrefsIn(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(hrefsIn);
  if (!node || typeof node !== "object") return [];
  const props = (node as { props?: { href?: unknown; children?: unknown } })
    .props;
  if (!props) return [];
  return [
    ...(typeof props.href === "string" ? [props.href] : []),
    ...hrefsIn(props.children),
  ];
}

describe("UsersAdminPage", () => {
  it("points to the Helfer, whose accounts are kept there", async () => {
    await actAs("admin");
    expect(hrefsIn(await UsersAdminPage())).toContain("/admin/helfer");
  });
});
