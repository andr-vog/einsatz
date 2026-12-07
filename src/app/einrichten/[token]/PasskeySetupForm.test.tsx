import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";

const browser = vi.hoisted(() => ({ startRegistration: vi.fn() }));
vi.mock("@simplewebauthn/browser", () => browser);

import {
  ALREADY_ON_DEVICE,
  PASSWORD_MANAGER_HINT,
} from "@/app/passkey-device-error";
import { DEVICE_REFUSED, PasskeySetupForm } from "./PasskeySetupForm";

const domError = (name: string) =>
  Object.assign(new Error("vom Gerät"), { name });

const OPTIONS = { challenge: "abc" } as never;
const RESPONSE = { id: "cred-1" };

function setup(over: Partial<Parameters<typeof PasskeySetupForm>[0]> = {}) {
  const props = {
    username: "el-nord",
    available: true,
    onStart: vi.fn(async () => ({ options: OPTIONS })),
    onComplete: vi.fn(async () => ({})),
    ...over,
  };
  render(<PasskeySetupForm {...props} />);
  return props;
}

const submit = () =>
  userEvent.click(screen.getByRole("button", { name: "Passkey anlegen" }));

beforeEach(() => {
  browser.startRegistration.mockReset();
  browser.startRegistration.mockResolvedValue(RESPONSE);
});

describe("PasskeySetupForm", () => {
  it("creates the passkey on the device and hands it over with its name", async () => {
    const props = setup();
    expect(screen.getByText("el-nord")).toBeInTheDocument();
    await submit();
    await vi.waitFor(() =>
      expect(props.onComplete).toHaveBeenCalledWith("Diensthandy", RESPONSE),
    );
    expect(browser.startRegistration).toHaveBeenCalledWith({
      optionsJSON: OPTIONS,
    });
  });

  it("shows when the link no longer holds", async () => {
    const props = setup({
      onStart: vi.fn(async () => ({
        error: "Dieser Einrichtungslink gilt nicht (mehr).",
      })),
    });
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dieser Einrichtungslink gilt nicht (mehr).",
    );
    expect(props.onComplete).not.toHaveBeenCalled();
  });

  it("says when the device already holds a passkey for the account", async () => {
    browser.startRegistration.mockRejectedValue(domError("InvalidStateError"));
    setup();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      ALREADY_ON_DEVICE,
    );
  });

  it("explains when the device creates no passkey", async () => {
    browser.startRegistration.mockRejectedValue(domError("NotAllowedError"));
    const props = setup();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(DEVICE_REFUSED);
    expect(screen.getByRole("alert")).toHaveTextContent(PASSWORD_MANAGER_HINT);
    expect(props.onComplete).not.toHaveBeenCalled();
  });

  it("offers nothing for a link that is not valid", () => {
    setup({ username: null });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/gilt nicht \(mehr\)/)).toBeInTheDocument();
  });

  it("offers nothing where the server has no passkey settings", () => {
    setup({ available: false });
    expect(screen.queryByRole("button")).toBeNull();
    expect(
      screen.getByText("Passkeys sind auf diesem Server nicht eingerichtet."),
    ).toBeInTheDocument();
  });
});
