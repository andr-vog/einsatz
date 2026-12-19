import { MantineProvider } from "@mantine/core";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import {
  applicationServerKey,
  type PushBrowser,
  PushSettings,
  type PushSettingsProps,
} from "./PushSettings";

const SUBSCRIPTION = {
  endpoint: "https://fcm.googleapis.com/fcm/send/geraet-1",
  keys: { p256dh: "BNc", auth: "tBH" },
};

function aBrowser(overrides: Partial<PushBrowser> = {}): PushBrowser {
  return {
    support: () => "ok",
    standalone: () => true,
    permission: () => "default",
    current: vi.fn(async () => null),
    subscribe: vi.fn(async () => SUBSCRIPTION),
    unsubscribe: vi.fn(async () => SUBSCRIPTION.endpoint),
    ...overrides,
  };
}

function renderSettings(
  browser: PushBrowser,
  overrides: Partial<PushSettingsProps> = {},
) {
  const props: PushSettingsProps = {
    publicKey: "BPUBLIC",
    enable: vi.fn(async () => ({})),
    disable: vi.fn(async () => ({})),
    test: vi.fn(async () => ({ message: "Gesendet." })),
    browser,
    ...overrides,
  };
  render(<PushSettings {...props} />);
  return props;
}

describe("PushSettings", () => {
  it("always says that it replaces no Alarmierung", async () => {
    renderSettings(aBrowser());
    expect(
      screen.getByText(
        "Ersetzt keine Alarmierung. Zustellung nicht garantiert.",
      ),
    ).toBeVisible();
    expect(
      await screen.findByRole("button", {
        name: "Benachrichtigungen erlauben",
      }),
    ).toBeVisible();
  });

  it("switches on with one tap and sends a test at once", async () => {
    const browser = aBrowser();
    const props = renderSettings(browser);

    await userEvent.click(
      await screen.findByRole("button", {
        name: "Benachrichtigungen erlauben",
      }),
    );

    expect(browser.subscribe).toHaveBeenCalledWith("BPUBLIC");
    expect(props.enable).toHaveBeenCalledWith(SUBSCRIPTION);
    expect(props.test).toHaveBeenCalledWith(SUBSCRIPTION.endpoint);
    expect(await screen.findByText("An auf diesem Gerät")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Gesendet.");
  });

  it("stays off when the person says no, and explains a blocked browser", async () => {
    let permission: NotificationPermission = "default";
    const browser = aBrowser({
      permission: () => permission,
      subscribe: vi.fn(async () => {
        permission = "denied";
        return null;
      }),
    });
    const props = renderSettings(browser);

    await userEvent.click(
      await screen.findByRole("button", {
        name: "Benachrichtigungen erlauben",
      }),
    );

    expect(props.enable).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/blockiert Benachrichtigungen/),
    ).toBeVisible();
  });

  it("gives the device back when the server refuses it", async () => {
    const browser = aBrowser();
    renderSettings(browser, {
      enable: vi.fn(async () => ({ error: "Push-Dienst unbekannt." })),
    });

    await userEvent.click(
      await screen.findByRole("button", {
        name: "Benachrichtigungen erlauben",
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Push-Dienst unbekannt.",
    );
    expect(browser.unsubscribe).toHaveBeenCalled();
    expect(screen.queryByText("An auf diesem Gerät")).toBeNull();
  });

  it("finds a device already on, tells the server again, and switches off", async () => {
    const browser = aBrowser({
      permission: () => "granted",
      current: vi.fn(async () => SUBSCRIPTION),
    });
    const props = renderSettings(browser);

    expect(await screen.findByText("An auf diesem Gerät")).toBeVisible();
    expect(props.enable).toHaveBeenCalledWith(SUBSCRIPTION);

    await userEvent.click(screen.getByRole("button", { name: "Test senden" }));
    await waitFor(() =>
      expect(props.test).toHaveBeenCalledWith(SUBSCRIPTION.endpoint),
    );

    await userEvent.click(screen.getByRole("button", { name: "Ausschalten" }));
    expect(props.disable).toHaveBeenCalledWith(SUBSCRIPTION.endpoint);
    expect(
      await screen.findByRole("button", {
        name: "Benachrichtigungen erlauben",
      }),
    ).toBeVisible();
  });

  it("shows when a test does not arrive", async () => {
    renderSettings(
      aBrowser({
        permission: () => "granted",
        current: vi.fn(async () => SUBSCRIPTION),
      }),
      { test: vi.fn(async () => ({ error: "Nicht mehr angemeldet." })) },
    );

    await userEvent.click(
      await screen.findByRole("button", { name: "Test senden" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nicht mehr angemeldet.",
    );
  });

  it("leads an iPhone in Safari to the Home-Bildschirm first", async () => {
    renderSettings(
      aBrowser({ support: () => "ios-browser", standalone: () => false }),
    );

    expect(await screen.findByText(/Zum Home-Bildschirm/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says so in a browser without Benachrichtigungen", async () => {
    renderSettings(aBrowser({ support: () => "unsupported" }));

    expect(
      await screen.findByText(/kann keine Benachrichtigungen empfangen/),
    ).toBeVisible();
  });

  it("suggests the Startbildschirm when not opened from there", async () => {
    renderSettings(aBrowser({ standalone: () => false }));

    expect(
      await screen.findByText(/„Zum Startbildschirm hinzufügen“/),
    ).toBeVisible();
  });
});

describe("PushSettings on the server", () => {
  it("asks the browser nothing while rendering, so the server can render it", () => {
    const browser = aBrowser({
      support: vi.fn(() => "ok" as const),
      standalone: vi.fn(() => false),
      permission: vi.fn(() => "default" as const),
    });

    renderToString(
      <MantineProvider>
        <PushSettings
          publicKey="BPUBLIC"
          enable={vi.fn(async () => ({}))}
          disable={vi.fn(async () => ({}))}
          test={vi.fn(async () => ({}))}
          browser={browser}
        />
      </MantineProvider>,
    );

    expect(browser.standalone).not.toHaveBeenCalled();
    expect(browser.support).not.toHaveBeenCalled();
    expect(browser.permission).not.toHaveBeenCalled();
  });
});

describe("applicationServerKey", () => {
  it("turns the base64url key into its bytes", () => {
    expect([...applicationServerKey("AQID_-8")]).toEqual([1, 2, 3, 255, 239]);
  });
});
