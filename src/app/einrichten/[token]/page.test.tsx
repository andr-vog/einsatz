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
vi.mock("./actions", () => ({
  setupOptionsAction: async () => ({}),
  completeSetupAction: async () => ({}),
}));

import { createSetupLink } from "@/server/auth/passkey-setup-links";
import { hashPassword } from "@/server/auth/password";
import { insertUser } from "@/server/auth/users";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPublicPage } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import type { PasskeySetupForm } from "./PasskeySetupForm";
import PasskeySetupPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

const open = async (token: string) =>
  (await PasskeySetupPage({
    params: Promise.resolve({ token }),
  })) as ReactElement<{
    children: ReactElement<Parameters<typeof PasskeySetupForm>[0]>;
  }>;

expectPublicPage(PasskeySetupPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ token: "egal" }) }),
});

describe("passkey setup page", () => {
  it("names the account a valid link belongs to", async () => {
    const el = await insertUser(db, {
      username: "el-nord",
      passwordHash: await hashPassword("niemand-kennt-es"),
      role: "einsatzleiter_mobil",
    });
    const { token } = await createSetupLink(db, el.id, "chef");
    const page = await open(token);
    expect(page.props.children.props).toMatchObject({
      username: "el-nord",
      available: true,
    });
  });

  it("names no one for a link that is not valid", async () => {
    const page = await open("no-such-link");
    expect(page.props.children.props.username).toBeNull();
  });
});
