import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutgoingMail } from "@/server/archive/archive-mail";
import type { Db } from "@/server/db/db";
import { forgetServiceKeys } from "@/server/settings/service-keys";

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
  resetPasswordAction: async () => ({}),
  resetPasskeyOptionsAction: async () => ({}),
  resetPasswordWithPasskeyAction: async () => ({}),
}));

import { hashPassword } from "@/server/auth/password";
import { requestPasswordReset } from "@/server/auth/password-reset";
import { insertUser } from "@/server/auth/users";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPublicPage } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import type { PasswordResetForm } from "./PasswordResetForm";
import PasswordResetPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetServiceKeys();
});

const open = async (token: string) =>
  (await PasswordResetPage({
    params: Promise.resolve({ token }),
  })) as ReactElement<{
    children: ReactElement<Parameters<typeof PasswordResetForm>[0]>;
  }>;

expectPublicPage(PasswordResetPage, {
  actAs,
  props: () => ({ params: Promise.resolve({ token: "egal" }) }),
});

describe("password reset page", () => {
  it("names the account a valid link belongs to, without spending it", async () => {
    vi.stubEnv("SMTP_HOST", "mail.example.org");
    vi.stubEnv("SMTP_FROM", "lage@example.org");
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: await hashPassword("das-alte-passwort"),
      role: "fuehrung",
    });
    await db.query(
      "UPDATE users SET email = 'anna@example.org' WHERE id = $1",
      [anna.id],
    );
    const sent: OutgoingMail[] = [];
    await requestPasswordReset(db, "anna", "192.0.2.1", async (_c, mail) => {
      sent.push(mail);
    });
    const token = /passwort-neu\/(\S+)/.exec(sent[0].text)?.[1] ?? "";

    for (let i = 0; i < 2; i++) {
      expect((await open(token)).props.children.props.owner).toEqual({
        username: "anna",
        firstName: null,
        totp: false,
        passkey: false,
      });
    }
  });

  it("names no one for a link that is not valid", async () => {
    expect((await open("erfunden")).props.children.props.owner).toBeNull();
  });
});
