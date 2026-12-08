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
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { redirectTo: to });
  },
}));
vi.mock("./actions", () => ({
  changePasswordAction: async () => ({}),
  changeEmailAction: async () => ({}),
  logoutAction: async () => {},
  logoutOtherSessionsAction: async () => ({}),
  startTotpSetupAction: async () => ({}),
  confirmTotpSetupAction: async () => ({}),
  regenerateRecoveryCodesAction: async () => ({}),
  disableTotpAction: async () => ({}),
  passkeyRegistrationOptionsAction: async () => ({}),
  addPasskeyAction: async () => ({}),
  deletePasskeyAction: async () => ({}),
  setDevicePinAction: async () => ({}),
}));

import { findUserBySessionToken } from "@/server/auth/sessions";
import type { ActAs } from "@/test/action-checks";
import { freshDb } from "@/test/db";
import { expectPageRequiresLogin } from "@/test/page-checks";
import { render, screen } from "@/test/render";
import { signIn } from "@/test/sign-in";
import AccountPage from "./page";

let db: Db;

const actAs: ActAs = async (caller) => {
  state.token = caller === "anonymous" ? undefined : await signIn(db, caller);
};

beforeEach(async () => {
  db = await freshDb();
  state.db = db;
});

expectPageRequiresLogin(AccountPage, { actAs, forHelfer: true });

describe("account page", () => {
  it("offers to set the Tablet-PIN for a UHS-Tablet", async () => {
    await actAs("helfer");
    render(await AccountPage());
    expect(screen.getByText(/Noch keine Tablet-PIN gesetzt/)).toBeVisible();
  });

  it("leads Admin and Führung to Mein Dienst for the Benachrichtigungen; a Helfer comes from there", async () => {
    for (const role of ["admin", "fuehrung"] as const) {
      await actAs(role);
      const { unmount } = render(await AccountPage());
      expect(
        screen.getByRole("link", {
          name: /Mein Dienst: deine Einteilung und Benachrichtigungen/,
        }),
      ).toHaveAttribute("href", "/h");
      unmount();
    }
    await actAs("fuehrungsassistenz");
    render(await AccountPage());
    expect(
      screen.queryByRole("link", { name: /Mein Dienst: deine Einteilung/ }),
    ).toBeNull();
  });

  it("shows the account's own e-mail address", async () => {
    await actAs("fuehrung");
    const token = state.token ?? "";
    const user = await findUserBySessionToken(db, token);
    await db.query("UPDATE users SET email = 'ich@example.org' WHERE id = $1", [
      user?.id,
    ]);
    render(await AccountPage());
    expect(screen.getByLabelText(/^E-Mail-Adresse/)).toHaveValue(
      "ich@example.org",
    );
  });

  it("offers to log out everywhere else", async () => {
    await actAs("fuehrung");
    render(await AccountPage());
    expect(
      screen.getByRole("button", { name: "Überall abmelden" }),
    ).toBeVisible();
  });
});

describe("account page for Helfer", () => {
  it("leads back to Mein Dienst instead of the Lageführung", async () => {
    await actAs("helfer");
    render(await AccountPage());
    expect(screen.getByRole("link", { name: /Mein Dienst/ })).toHaveAttribute(
      "href",
      "/h",
    );
    expect(screen.queryByRole("link", { name: /Lageführung/ })).toBeNull();
  });
});

describe("passkeys on the account page", () => {
  it("lists the account's own passkeys only", async () => {
    await actAs("fuehrung");
    const other = await signIn(db, "fuehrungsassistenz");
    for (const [token, name] of [
      [state.token ?? "", "Eigenes iPhone"],
      [other, "Fremder Laptop"],
    ]) {
      const user = await findUserBySessionToken(db, token);
      await db.query(
        `INSERT INTO passkeys (id, user_id, credential_id, public_key, name)
         VALUES (gen_random_uuid(), $1, gen_random_uuid()::text, '\\x00', $2)`,
        [user?.id, name],
      );
    }
    render(await AccountPage());
    expect(screen.getByText("Eigenes iPhone")).toBeVisible();
    expect(screen.queryByText("Fremder Laptop")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Passkey hinzufügen" }),
    ).toBeVisible();
  });
});
