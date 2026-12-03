import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({
  db: undefined as unknown,
  cookies: new Map<string, string>(),
}));

vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) =>
      state.cookies.has(name) ? { value: state.cookies.get(name) } : undefined,
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("./actions", () => ({ replaceStartPasswordAction: vi.fn() }));

import { createChallenge } from "@/server/auth/login-challenges";
import { insertUser } from "@/server/auth/users";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLoginChallenge } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import { signIn } from "@/test/sign-in";
import StartPasswordPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.cookies.clear();
  if (caller !== "anonymous") {
    state.cookies.set("einsatz_session", await signIn(db, caller));
  }
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
  state.cookies.clear();
});

expectPageRequiresLoginChallenge(StartPasswordPage, {
  actAs,
  withChallenge: async () => {
    const user = await insertUser(db, {
      username: "challenged",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, user.id, "passwort-aendern"),
    );
  },
});

describe("StartPasswordPage", () => {
  it("asks for an own password while the Vor-Anmeldung is valid", async () => {
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "passwort-aendern"),
    );

    render(await StartPasswordPage());

    expect(
      screen.getByLabelText(/^Neues Passwort/, {
        selector: "input[name=password]",
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/wiederholen/)).toBeInTheDocument();
  });

  it("sends back to the login without a valid Vor-Anmeldung, or one for setting up", async () => {
    await expect(StartPasswordPage()).rejects.toMatchObject({
      redirectTo: "/login",
    });
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "einrichtung"),
    );
    await expect(StartPasswordPage()).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });

  it("sends a signed-in user to the start page", async () => {
    await actAs("fuehrung");
    await expect(StartPasswordPage()).rejects.toMatchObject({
      redirectTo: "/",
    });
  });
});
