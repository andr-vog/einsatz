import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, routerRefresh, screen } from "@/test/render";
import { TwoFactorPanel, type TwoFactorPanelProps } from "./TwoFactorPanel";

function setup(over: Partial<TwoFactorPanelProps> = {}) {
  const props: TwoFactorPanelProps = {
    enabled: true,
    enabledAt: "2026-11-28T10:00:00Z",
    recoveryCodesLeft: 8,
    required: false,
    onStart: vi.fn(async () => ({
      uri: "otpauth://totp/Einsatz:anna?secret=JBSWY3DPEHPK3PXP",
      secret: "JBSWY3DPEHPK3PXP",
    })),
    setupAction: vi.fn(async () => ({})),
    regenerateAction: vi.fn(async () => ({})),
    disableAction: vi.fn(async () => ({})),
    ...over,
  };
  render(<TwoFactorPanel {...props} />);
  return props;
}

/** Startet die Einrichtung mit dem aktuellen Passwort. */
async function startSetup() {
  await userEvent.type(
    screen.getByLabelText("Aktuelles Passwort zum Einrichten"),
    "my-password",
  );
  await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));
}

function renderPanel(over: Partial<TwoFactorPanelProps>) {
  return render(
    <TwoFactorPanel
      enabled
      enabledAt={null}
      recoveryCodesLeft={0}
      required={false}
      onStart={async () => ({
        uri: "otpauth://totp/Einsatz:anna?secret=JBSWY3DPEHPK3PXP",
        secret: "JBSWY3DPEHPK3PXP",
      })}
      setupAction={async () => ({})}
      regenerateAction={async () => ({})}
      disableAction={async () => ({})}
      {...over}
    />,
  );
}

describe("TwoFactorPanel", () => {
  it("shows since when TOTP is on and how many recovery codes are left", () => {
    setup();
    expect(
      screen.getByText(/Aktiv seit 28\.11\.26.*Noch 8 Wiederherstellungscodes/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Nur noch wenige/)).toBeNull();
  });

  it("warns when few recovery codes are left", () => {
    setup({ recoveryCodesLeft: 2 });
    expect(
      screen.getByText(/Nur noch wenige Wiederherstellungscodes/),
    ).toBeInTheDocument();
  });

  it("asks for the current password to switch off", () => {
    setup();
    expect(
      screen.getByLabelText("Aktuelles Passwort zum Abschalten"),
    ).toHaveAttribute("name", "currentPassword");
    expect(
      screen.getByLabelText(
        "Aktuelles Passwort für neue Wiederherstellungscodes",
      ),
    ).toHaveAttribute("name", "currentPassword");
  });

  it("offers switching off only where it is not required", () => {
    setup({ required: true });
    expect(screen.queryByRole("button", { name: "Abschalten" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Neue Codes erzeugen" }),
    ).toBeInTheDocument();
  });

  it("shows new recovery codes once they are made, and hides them and reloads the page once noted", async () => {
    routerRefresh.mockClear();
    setup({
      regenerateAction: async () => ({
        recoveryCodes: Array.from(
          { length: 10 },
          (_, i) => `CCCC-DDDD-${i}${i}`,
        ),
      }),
    });
    await userEvent.type(
      screen.getByLabelText(
        "Code aus der App für neue Wiederherstellungscodes",
      ),
      "123456",
    );
    await userEvent.type(
      screen.getByLabelText(
        "Aktuelles Passwort für neue Wiederherstellungscodes",
      ),
      "my-password",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Neue Codes erzeugen" }),
    );
    expect(await screen.findByTestId("recovery-codes")).toHaveTextContent(
      "CCCC-DDDD-00",
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Codes notiert, weiter" }),
    );

    expect(screen.queryByTestId("recovery-codes")).toBeNull();
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("reloads the page once the codes of a new setup are noted", async () => {
    routerRefresh.mockClear();
    setup({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
      setupAction: async () => ({
        recoveryCodes: Array.from(
          { length: 10 },
          (_, i) => `EEEE-FFFF-${i}${i}`,
        ),
      }),
    });
    await startSetup();
    await userEvent.type(
      await screen.findByLabelText(/Code aus der App/),
      "123456",
    );
    await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));
    await screen.findByTestId("recovery-codes");

    await userEvent.click(
      screen.getByRole("button", { name: "Codes notiert, weiter" }),
    );

    expect(screen.queryByTestId("recovery-codes")).toBeNull();
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("starts the setup where TOTP is not on yet", async () => {
    const props = setup({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
    });
    expect(screen.getByText(/Nicht eingerichtet\./)).toBeInTheDocument();
    await startSetup();
    expect(props.onStart).toHaveBeenCalledWith("my-password");
    expect(await screen.findByTestId("totp-secret")).toHaveTextContent(
      "JBSWY3DPEHPK3PXP",
    );
  });

  it("sets up inside the panel, without a second frame or heading", async () => {
    const { container } = renderPanel({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
      setupAction: vi.fn(async () => ({ recoveryCodes: ["AAAA-BBBB-CC"] })),
    });
    const frames = () => container.querySelectorAll(".mantine-Paper-root");
    await startSetup();
    await screen.findByTestId("totp-secret");

    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Zwei-Faktor-Anmeldung",
    ]);
    expect(frames()).toHaveLength(1);

    await userEvent.type(screen.getByLabelText(/Code aus der App/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));
    await screen.findByTestId("recovery-codes");
    expect(frames()).toHaveLength(1);
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Zwei-Faktor-Anmeldung",
      "Wiederherstellungscodes",
    ]);
  });
});
