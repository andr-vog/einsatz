import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";

const browser = vi.hoisted(() => ({
  browserSupportsWebAuthn: vi.fn(),
  startAuthentication: vi.fn(),
}));
vi.mock("@simplewebauthn/browser", () => browser);

import { NO_PASSKEY_CHOSEN, WRONG_ADDRESS } from "@/app/passkey-device-error";
import { PasskeyLoginButton } from "./PasskeyLoginButton";

const domError = (name: string) =>
  Object.assign(new Error("vom Gerät"), { name });

const OPTIONS = { challenge: "abc" };
const RESPONSE = { id: "cred-1" };

function setup(over: Partial<Parameters<typeof PasskeyLoginButton>[0]> = {}) {
  const props = {
    onOptions: vi.fn(async () => ({ options: OPTIONS })),
    onLogin: vi.fn(async () => ({})),
    ...over,
  };
  render(<PasskeyLoginButton {...props} />);
  return props;
}

const button = () =>
  screen.findByRole("button", { name: "Mit Passkey anmelden" });

beforeEach(() => {
  browser.browserSupportsWebAuthn.mockReturnValue(true);
  browser.startAuthentication.mockReset();
  browser.startAuthentication.mockResolvedValue(RESPONSE);
});

describe("PasskeyLoginButton", () => {
  it("shows why no login could start", async () => {
    const props = setup({
      onOptions: vi.fn(async () => ({ error: "Zu viele Versuche." })),
    });
    await userEvent.click(await button());
    expect(await screen.findByText("Zu viele Versuche.")).toBeInTheDocument();
    expect(browser.startAuthentication).not.toHaveBeenCalled();
    expect(props.onLogin).not.toHaveBeenCalled();
  });

  it("hands the device's answer to the login", async () => {
    const props = setup();
    await userEvent.click(await button());
    await vi.waitFor(() =>
      expect(props.onLogin).toHaveBeenCalledWith(RESPONSE),
    );
    expect(browser.startAuthentication).toHaveBeenCalledWith({
      optionsJSON: OPTIONS,
    });
  });

  it("shows why the login failed", async () => {
    setup({
      onLogin: vi.fn(async () => ({
        error: "Anmeldung mit Passkey fehlgeschlagen.",
      })),
    });
    await userEvent.click(await button());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Anmeldung mit Passkey fehlgeschlagen.",
    );
  });

  it("explains when no passkey was chosen", async () => {
    browser.startAuthentication.mockRejectedValue(domError("NotAllowedError"));
    const props = setup();
    await userEvent.click(await button());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      NO_PASSKEY_CHOSEN,
    );
    expect(props.onLogin).not.toHaveBeenCalled();
  });

  it("says when the passkey does not belong to this address", async () => {
    browser.startAuthentication.mockRejectedValue(domError("SecurityError"));
    setup();
    await userEvent.click(await button());
    expect(await screen.findByRole("alert")).toHaveTextContent(WRONG_ADDRESS);
  });

  it("stays quiet when a newer request replaced the query", async () => {
    browser.startAuthentication.mockRejectedValue(domError("AbortError"));
    const props = setup();
    await userEvent.click(await button());
    await vi.waitFor(() =>
      expect(browser.startAuthentication).toHaveBeenCalled(),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(props.onLogin).not.toHaveBeenCalled();
  });

  it("does not show up where the browser cannot do passkeys", () => {
    browser.browserSupportsWebAuthn.mockReturnValue(false);
    setup();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("oder")).toBeNull();
  });
});
