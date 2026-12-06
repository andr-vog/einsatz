import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { InvitationForm, PASSWORDS_DIFFER } from "./InvitationForm";

const OWNER = { firstName: "Vico", username: "STMVicoVogelgesang" };

describe("InvitationForm", () => {
  it("names the user name and sets the password", async () => {
    const onRedeem = vi.fn(async () => ({}));
    render(<InvitationForm owner={OWNER} onRedeem={onRedeem} />);
    expect(screen.getByText("STMVicoVogelgesang")).toBeVisible();
    await userEvent.type(
      screen.getByLabelText(/^Passwort\s*\*?$/),
      "ein-gutes-passwort",
    );
    await userEvent.type(
      screen.getByLabelText(/Passwort wiederholen/),
      "ein-gutes-passwort",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Passwort setzen und anmelden" }),
    );
    expect(onRedeem).toHaveBeenCalledWith("ein-gutes-passwort");
  });

  it("refuses two different passwords before asking the server", async () => {
    const onRedeem = vi.fn(async () => ({}));
    render(<InvitationForm owner={OWNER} onRedeem={onRedeem} />);
    await userEvent.type(
      screen.getByLabelText(/^Passwort\s*\*?$/),
      "ein-gutes-passwort",
    );
    await userEvent.type(
      screen.getByLabelText(/Passwort wiederholen/),
      "ein-anderes-passwort",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Passwort setzen und anmelden" }),
    );
    expect(await screen.findByText(PASSWORDS_DIFFER)).toBeVisible();
    expect(onRedeem).not.toHaveBeenCalled();
  });

  it("says when the invitation is not valid", () => {
    render(<InvitationForm owner={null} onRedeem={vi.fn()} />);
    expect(screen.getByText(/gilt nicht \(mehr\)/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
