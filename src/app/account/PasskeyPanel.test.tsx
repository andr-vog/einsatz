import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, routerRefresh, screen, waitFor, within } from "@/test/render";

const browser = vi.hoisted(() => ({ startRegistration: vi.fn() }));
vi.mock("@simplewebauthn/browser", () => browser);

import {
  ALREADY_ON_DEVICE,
  PASSWORD_MANAGER_HINT,
} from "@/app/passkey-device-error";
import { DEVICE_REFUSED, PasskeyPanel, type PasskeyView } from "./PasskeyPanel";

const domError = (name: string) =>
  Object.assign(new Error("vom Gerät"), { name });

const OPTIONS = { challenge: "abc" } as never;
const RESPONSE = { id: "cred-1" };

const IPHONE: PasskeyView = {
  id: "p1",
  name: "iPhone",
  createdAt: "2026-12-03T18:12:00Z",
  lastUsedAt: null,
};

function setup(over: Partial<Parameters<typeof PasskeyPanel>[0]> = {}) {
  const props = {
    passkeys: [IPHONE],
    available: true,
    onStart: vi.fn(async () => ({ options: OPTIONS })),
    onAdd: vi.fn(async () => ({})),
    onDelete: vi.fn(async () => ({})),
    ...over,
  };
  render(<PasskeyPanel {...props} />);
  return props;
}

async function fillAndSubmit(name = "Laptop", password = "my-password") {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/Bezeichnung/), name);
  await user.type(screen.getByLabelText(/Aktuelles Passwort/), password);
  await user.click(screen.getByRole("button", { name: "Passkey hinzufügen" }));
  return user;
}

beforeEach(() => {
  browser.startRegistration.mockReset();
  browser.startRegistration.mockResolvedValue(RESPONSE);
  routerRefresh.mockClear();
});

describe("PasskeyPanel", () => {
  it("lists each passkey with when it was added and last used", () => {
    setup({
      passkeys: [
        IPHONE,
        {
          ...IPHONE,
          id: "p2",
          name: "Laptop",
          lastUsedAt: "2026-12-03T19:00:00Z",
        },
      ],
    });
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent(
      "iPhonehinzugefügt 03.12.26, 19:12 · noch nie genutzt",
    );
    expect(items[1]).toHaveTextContent("zuletzt genutzt 03.12.26, 20:00");
  });

  it("says so when there is no passkey yet", () => {
    setup({ passkeys: [] });
    expect(
      screen.getByText("Noch kein Passkey hinterlegt."),
    ).toBeInTheDocument();
  });

  it("adds a passkey: password first, then the device, then the name", async () => {
    const props = setup();
    await fillAndSubmit(" Laptop ");

    await screen.findByText("Passkey „Laptop“ hinzugefügt.");
    expect(props.onStart).toHaveBeenCalledWith("my-password");
    expect(browser.startRegistration).toHaveBeenCalledWith({
      optionsJSON: OPTIONS,
    });
    expect(props.onAdd).toHaveBeenCalledWith(" Laptop ", RESPONSE);
    expect(routerRefresh).toHaveBeenCalled();
    expect(screen.getByLabelText(/Aktuelles Passwort/)).toHaveValue("");
  });

  it("does not ask the device when the password is wrong", async () => {
    const props = setup({
      onStart: vi.fn(async () => ({
        error: "Das aktuelle Passwort ist nicht korrekt.",
      })),
    });
    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das aktuelle Passwort ist nicht korrekt.",
    );
    expect(browser.startRegistration).not.toHaveBeenCalled();
    expect(props.onAdd).not.toHaveBeenCalled();
  });

  it("says when the device already holds a passkey for the account", async () => {
    browser.startRegistration.mockRejectedValue(domError("InvalidStateError"));
    setup();
    await fillAndSubmit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      ALREADY_ON_DEVICE,
    );
  });

  it("explains when the device creates no passkey", async () => {
    browser.startRegistration.mockRejectedValue(domError("NotAllowedError"));
    const props = setup();
    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(DEVICE_REFUSED);
    expect(screen.getByRole("alert")).toHaveTextContent(PASSWORD_MANAGER_HINT);
    expect(props.onAdd).not.toHaveBeenCalled();
  });

  it("shows the server's refusal of the passkey", async () => {
    setup({
      onAdd: vi.fn(async () => ({
        error: "Dieser Passkey ist schon hinterlegt.",
      })),
    });
    await fillAndSubmit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dieser Passkey ist schon hinterlegt.",
    );
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("removes a passkey after asking", async () => {
    const props = setup();
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Passkey iPhone entfernen" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Mit „iPhone“ kannst du dich danach");
    expect(dialog).toHaveTextContent(
      "Deine Sitzungen auf allen anderen Geräten enden.",
    );
    await user.type(
      within(dialog).getByLabelText(/Aktuelles Passwort/),
      "my-password",
    );
    await user.click(within(dialog).getByRole("button", { name: "Entfernen" }));

    await waitFor(() =>
      expect(props.onDelete).toHaveBeenCalledWith("p1", "my-password"),
    );
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("keeps the dialog open with the refusal of a wrong password", async () => {
    setup({
      onDelete: vi.fn(async () => ({
        error: "Das aktuelle Passwort ist nicht korrekt.",
      })),
    });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Passkey iPhone entfernen" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Aktuelles Passwort/), "x");
    await user.click(within(dialog).getByRole("button", { name: "Entfernen" }));

    expect(
      await within(dialog).findByText(
        "Das aktuelle Passwort ist nicht korrekt.",
      ),
    ).toBeInTheDocument();
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("offers no adding when the server has no passkey settings", () => {
    setup({ available: false });
    expect(
      screen.queryByRole("button", { name: "Passkey hinzufügen" }),
    ).toBeNull();
    expect(
      screen.getByText("Passkeys sind auf diesem Server nicht eingerichtet."),
    ).toBeInTheDocument();
  });
});
