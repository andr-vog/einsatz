import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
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

  it("offers switching off only where it is not required", () => {
    setup({ required: true });
    expect(screen.queryByRole("button", { name: "Abschalten" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Neue Codes erzeugen" }),
    ).toBeInTheDocument();
  });

  it("shows new recovery codes once they are made", async () => {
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
    await userEvent.click(
      screen.getByRole("button", { name: "Neue Codes erzeugen" }),
    );
    expect(await screen.findByTestId("recovery-codes")).toHaveTextContent(
      "CCCC-DDDD-00",
    );
    expect(
      screen.getByRole("link", { name: "Codes notiert, weiter" }),
    ).toHaveAttribute("href", "/account");
  });

  it("starts the setup where TOTP is not on yet", async () => {
    const props = setup({
      enabled: false,
      enabledAt: null,
      recoveryCodesLeft: 0,
    });
    expect(screen.getByText(/Nicht eingerichtet\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));
    expect(props.onStart).toHaveBeenCalled();
    expect(await screen.findByTestId("totp-secret")).toHaveTextContent(
      "JBSWY3DPEHPK3PXP",
    );
  });
});
