import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";

const browser = vi.hoisted(() => ({
  startAuthentication: vi.fn(),
}));
vi.mock("@simplewebauthn/browser", () => browser);

import { PASSWORDS_DIFFER } from "@/app/einladung/[token]/InvitationForm";
import { PasswordResetForm, type ResetOwner } from "./PasswordResetForm";

const PLAIN: ResetOwner = {
  username: "STMVicoVogelgesang",
  firstName: "Vico",
  totp: false,
  passkey: false,
};

function setup(owner: ResetOwner | null = PLAIN) {
  const props = {
    owner,
    onReset: vi.fn(async () => ({})),
    onPasskeyOptions: vi.fn(async () => ({ options: { challenge: "abc" } })),
    onResetWithPasskey: vi.fn(async () => ({})),
  };
  render(<PasswordResetForm {...props} />);
  return props;
}

async function typePasswords(first = "ein-neues-passwort", second = first) {
  await userEvent.type(screen.getByLabelText(/^Neues Passwort/), first);
  await userEvent.type(screen.getByLabelText(/Passwort wiederholen/), second);
}

beforeEach(() => {
  browser.startAuthentication.mockReset();
  browser.startAuthentication.mockResolvedValue({ id: "cred-1" });
});

describe("PasswordResetForm", () => {
  it("names the account and sets the password", async () => {
    const props = setup();
    expect(screen.getByText("STMVicoVogelgesang")).toBeVisible();
    expect(screen.queryByLabelText(/Authenticator-App/)).toBeNull();
    await typePasswords();
    await userEvent.click(
      screen.getByRole("button", { name: "Passwort setzen" }),
    );
    expect(props.onReset).toHaveBeenCalledWith("ein-neues-passwort", undefined);
  });

  it("refuses two different passwords before asking the server", async () => {
    const props = setup();
    await typePasswords("ein-neues-passwort", "ein-anderes-passwort");
    await userEvent.click(
      screen.getByRole("button", { name: "Passwort setzen" }),
    );
    expect(await screen.findByText(PASSWORDS_DIFFER)).toBeVisible();
    expect(props.onReset).not.toHaveBeenCalled();
  });

  it("asks for the code of an account with TOTP", async () => {
    const props = setup({ ...PLAIN, totp: true });
    await typePasswords();
    await userEvent.type(
      screen.getByLabelText(/Code aus der Authenticator-App/),
      "123456",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Passwort setzen" }),
    );
    expect(props.onReset).toHaveBeenCalledWith("ein-neues-passwort", "123456");
  });

  it("confirms with a passkey when that is the account's only second factor", async () => {
    const props = setup({ ...PLAIN, passkey: true });
    expect(
      screen.queryByRole("button", { name: "Passwort setzen" }),
    ).toBeNull();
    await typePasswords();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Mit Passkey bestätigen und Passwort setzen",
      }),
    );
    expect(props.onPasskeyOptions).toHaveBeenCalled();
    expect(browser.startAuthentication).toHaveBeenCalledWith({
      optionsJSON: { challenge: "abc" },
    });
    expect(props.onResetWithPasskey).toHaveBeenCalledWith(
      "ein-neues-passwort",
      { id: "cred-1" },
    );
  });

  it("wants the new password before the passkey", async () => {
    const props = setup({ ...PLAIN, passkey: true });
    await userEvent.click(
      screen.getByRole("button", {
        name: "Mit Passkey bestätigen und Passwort setzen",
      }),
    );
    expect(
      await screen.findByText("Bitte zuerst das neue Passwort eingeben."),
    ).toBeVisible();
    expect(props.onPasskeyOptions).not.toHaveBeenCalled();
  });

  it("offers a new link when this one is not valid", () => {
    setup(null);
    expect(screen.getByText(/gilt nicht \(mehr\)/)).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Neuen Link anfordern" }),
    ).toHaveAttribute("href", "/passwort-vergessen");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
