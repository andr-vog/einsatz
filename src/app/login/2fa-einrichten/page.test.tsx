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
vi.mock("./actions", () => ({
  confirmEnrollmentAction: vi.fn(),
  finishEnrollmentAction: vi.fn(),
}));

import { generateSync } from "otplib";
import { createChallenge } from "@/server/auth/login-challenges";
import {
  confirmTotpEnrollment,
  pendingTotpEnrollment,
} from "@/server/auth/totp";
import { insertUser } from "@/server/auth/users";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLoginChallenge } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import { signIn } from "@/test/sign-in";
import { enableTotp } from "@/test/totp";
import EnrollmentPage from "./page";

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

expectPageRequiresLoginChallenge(EnrollmentPage, {
  actAs,
  withChallenge: async () => {
    const user = await insertUser(db, {
      username: "challenged",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, user.id, "einrichtung"),
    );
  },
});

describe("EnrollmentPage", () => {
  it("shows the same QR code and key on every load until it is confirmed", async () => {
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "einrichtung"),
    );

    const { unmount } = render(await EnrollmentPage());
    const secret = screen.getByTestId("totp-secret").textContent;
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(
      screen.getByLabelText("QR-Code für die Authenticator-App"),
    ).toBeInTheDocument();
    unmount();

    render(await EnrollmentPage());
    expect(screen.getByTestId("totp-secret").textContent).toBe(secret);
  });

  it("shows a new secret to every new Vor-Anmeldung, so nobody else sees the one being set up", async () => {
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "einrichtung"),
    );
    const { unmount } = render(await EnrollmentPage());
    const first = screen.getByTestId("totp-secret").textContent;
    unmount();

    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "einrichtung"),
    );
    render(await EnrollmentPage());
    expect(screen.getByTestId("totp-secret").textContent).not.toBe(first);
  });

  it("offers only the way on, no new QR code, once this Vor-Anmeldung has set TOTP up", async () => {
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    const challenge = await createChallenge(db, anna.id, "einrichtung");
    state.cookies.set("einsatz_login", challenge);
    const { secret } = await pendingTotpEnrollment(db, { challenge });
    await confirmTotpEnrollment(
      db,
      { challenge },
      generateSync({ secret, epoch: Math.floor(Date.now() / 1000) }),
    );

    render(await EnrollmentPage());

    expect(screen.queryByTestId("totp-secret")).toBeNull();
    expect(screen.getByRole("button", { name: "Weiter" })).toBeInTheDocument();
  });

  it("sends back to the login once TOTP was set up elsewhere", async () => {
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "einrichtung"),
    );
    await enableTotp(db, anna.id);

    await expect(EnrollmentPage()).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });

  it("sends back to the login without a valid Vor-Anmeldung, or one for the second factor", async () => {
    await expect(EnrollmentPage()).rejects.toMatchObject({
      redirectTo: "/login",
    });
    const anna = await insertUser(db, {
      username: "anna",
      passwordHash: "x",
      role: "fuehrung",
    });
    state.cookies.set(
      "einsatz_login",
      await createChallenge(db, anna.id, "zweiter-faktor"),
    );
    await expect(EnrollmentPage()).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });

  it("sends a signed-in user to the overview", async () => {
    await actAs("fuehrung");
    await expect(EnrollmentPage()).rejects.toMatchObject({
      redirectTo: "/rahmeneinsaetze",
    });
  });
});
