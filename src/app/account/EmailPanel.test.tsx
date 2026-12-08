import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { EmailPanel } from "./EmailPanel";

describe("EmailPanel", () => {
  it("shows the address and saves a new one with the current password", async () => {
    const onSave = vi.fn(async () => ({}));
    render(<EmailPanel email="alt@example.org" onSave={onSave} />);
    const input = screen.getByLabelText(/^E-Mail-Adresse/);
    expect(input).toHaveValue("alt@example.org");
    await userEvent.clear(input);
    await userEvent.type(input, "neu@example.org");
    await userEvent.type(screen.getByLabelText(/Aktuelles Passwort/), "geheim");
    await userEvent.click(
      screen.getByRole("button", { name: "Adresse speichern" }),
    );
    expect(onSave).toHaveBeenCalledWith("neu@example.org", "geheim");
    expect(
      await screen.findByText("Die E-Mail-Adresse ist gespeichert."),
    ).toBeVisible();
    expect(screen.getByLabelText(/Aktuelles Passwort/)).toHaveValue("");
  });

  it("shows why saving failed", async () => {
    render(
      <EmailPanel
        email={null}
        onSave={async () => ({
          error: "Das aktuelle Passwort ist nicht korrekt.",
        })}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Aktuelles Passwort/), "x");
    await userEvent.click(
      screen.getByRole("button", { name: "Adresse speichern" }),
    );
    expect(
      await screen.findByText("Das aktuelle Passwort ist nicht korrekt."),
    ).toBeVisible();
    expect(
      screen.queryByText("Die E-Mail-Adresse ist gespeichert."),
    ).toBeNull();
  });
});
