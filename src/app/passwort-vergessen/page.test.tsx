import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  requestPasswordResetAction: async () => ({}),
}));

import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPublicPage } from "@/test/page-checks";
import { signIn } from "@/test/sign-in";
import type { ForgotPasswordForm } from "./ForgotPasswordForm";
import ForgotPasswordPage from "./page";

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

expectPublicPage(ForgotPasswordPage, { actAs, props: () => undefined });

const form = () =>
  (
    ForgotPasswordPage() as ReactElement<{
      children: ReactElement<Parameters<typeof ForgotPasswordForm>[0]>;
    }>
  ).props.children.props;

describe("forgot password page", () => {
  it("offers the form only with mail set up", () => {
    expect(form().available).toBe(false);
    vi.stubEnv("SMTP_HOST", "mail.example.org");
    vi.stubEnv("SMTP_FROM", "lage@example.org");
    expect(form().available).toBe(true);
  });
});
