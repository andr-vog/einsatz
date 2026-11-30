import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { EnrollmentForm } from "./EnrollmentForm";

const URI = "otpauth://totp/Rahmeneinsatz%20(DRK):anna?secret=JBSWY3DPEHPK3PXP";

describe("EnrollmentForm", () => {
  it("shows the QR code and the key, and sends the code", async () => {
    const action = vi.fn(async () => ({}));
    render(
      <EnrollmentForm action={action} uri={URI} secret="JBSWY3DPEHPK3PXP" />,
    );
    expect(
      screen.getByLabelText("QR-Code für die Authenticator-App"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("totp-secret")).toHaveTextContent(
      "JBSWY3DPEHPK3PXP",
    );

    await userEvent.type(screen.getByLabelText(/Code aus der App/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));
    const [, sent] = action.mock.calls[0] as unknown as [unknown, FormData];
    expect(sent.get("code")).toBe("123456");
  });

  it("shows the recovery codes once set up, with the way on", async () => {
    const codes = Array.from({ length: 10 }, (_, i) => `AAAA-BBBB-${i}${i}`);
    render(
      <EnrollmentForm
        action={async () => ({ recoveryCodes: codes })}
        uri={URI}
        secret="JBSWY3DPEHPK3PXP"
      />,
    );
    await userEvent.type(screen.getByLabelText(/Code aus der App/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));

    const shown = await screen.findByTestId("recovery-codes");
    expect(within(shown).getAllByText(/AAAA-BBBB-/)).toHaveLength(10);
    expect(
      screen.getByText(/nur dieses eine Mal angezeigt/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Codes notiert, weiter" }),
    ).toHaveAttribute("href", "/");
  });

  it("leads on to an explicitly given place instead of the start page", async () => {
    render(
      <EnrollmentForm
        action={async () => ({ recoveryCodes: ["AAAA-BBBB-00"] })}
        uri={URI}
        secret="JBSWY3DPEHPK3PXP"
        next="/account"
      />,
    );
    await userEvent.type(screen.getByLabelText(/Code aus der App/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Einrichten" }));
    expect(
      await screen.findByRole("link", { name: "Codes notiert, weiter" }),
    ).toHaveAttribute("href", "/account");
  });
});
