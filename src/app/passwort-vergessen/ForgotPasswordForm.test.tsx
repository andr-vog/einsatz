import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { ForgotPasswordForm } from "./ForgotPasswordForm";

describe("ForgotPasswordForm", () => {
  it("asks for a link and then gives the same answer whatever came back", async () => {
    const onRequest = vi.fn(async () => ({}));
    render(<ForgotPasswordForm available onRequest={onRequest} />);
    await userEvent.type(
      screen.getByLabelText(/Nutzername oder E-Mail-Adresse/),
      "anna",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Link anfordern" }),
    );
    expect(onRequest).toHaveBeenCalledWith("anna");
    expect(
      await screen.findByText(
        /Wenn ein passendes Konto eine E-Mail-Adresse hat/,
      ),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Link anfordern" })).toBeNull();
  });

  it("shows an error from the server and keeps the form", async () => {
    render(
      <ForgotPasswordForm
        available
        onRequest={async () => ({ error: "Bitte eingeben." })}
      />,
    );
    await userEvent.type(
      screen.getByLabelText(/Nutzername oder E-Mail-Adresse/),
      "x",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Link anfordern" }),
    );
    expect(await screen.findByText("Bitte eingeben.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Link anfordern" }),
    ).toBeVisible();
  });

  it("points to the Führung when mail is not set up", () => {
    render(<ForgotPasswordForm available={false} onRequest={vi.fn()} />);
    expect(screen.getByText(/wende dich an die Führung/)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Zurück zur Anmeldung" }),
    ).toHaveAttribute("href", "/login");
  });
});
