import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, notificationArea, render, screen } from "@/test/render";
import { type LoginAction, LoginForm } from "./LoginForm";

describe("LoginForm", () => {
  it("renders username and password fields and a submit button", () => {
    render(<LoginForm action={async () => ({})} />);
    expect(screen.getByLabelText(/Nutzername/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Passwort/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Anmelden" }),
    ).toBeInTheDocument();
  });

  it("shows the generic error the action returns in the form", async () => {
    const action = vi.fn<LoginAction>(async () => ({
      error: "Anmeldung fehlgeschlagen.",
    }));
    render(<LoginForm action={action} />);

    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "anna" },
    });
    fireEvent.change(screen.getByLabelText(/Passwort/), {
      target: { value: "wrong-password" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Anmeldung fehlgeschlagen.");
    expect(notificationArea()).not.toContainElement(alert);
  });

  it("keeps the username after a failed login", async () => {
    render(<LoginForm action={async () => ({ error: "Fehlgeschlagen." })} />);
    await userEvent.type(screen.getByLabelText(/Nutzername/), "anna");
    await userEvent.type(screen.getByLabelText(/Passwort/), "wrong-password");

    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));

    await screen.findByRole("alert");
    expect(screen.getByLabelText(/Nutzername/)).toHaveValue("anna");
  });

  it("submits the entered credentials to the action", async () => {
    const action = vi.fn<LoginAction>(async () => ({}));
    render(<LoginForm action={action} />);

    fireEvent.change(screen.getByLabelText(/Nutzername/), {
      target: { value: "anna" },
    });
    fireEvent.change(screen.getByLabelText(/Passwort/), {
      target: { value: "a-good-password" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));

    expect(action).toHaveBeenCalled();
    const formData = action.mock.calls[0][1];
    expect(formData.get("username")).toBe("anna");
    expect(formData.get("password")).toBe("a-good-password");
  });

  it("offers “Passwort vergessen?” only when asked to", () => {
    const { unmount } = render(<LoginForm action={async () => ({})} />);
    expect(
      screen.queryByRole("link", { name: "Passwort vergessen?" }),
    ).toBeNull();
    unmount();
    render(<LoginForm action={async () => ({})} forgotPassword />);
    expect(
      screen.getByRole("link", { name: "Passwort vergessen?" }),
    ).toHaveAttribute("href", "/passwort-vergessen");
  });

  it("confirms a changed password", () => {
    render(<LoginForm action={async () => ({})} passwordChanged />);
    expect(screen.getByText(/Dein Passwort ist geändert/)).toBeVisible();
  });
});
