import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { SecondFactorForm } from "./SecondFactorForm";

describe("SecondFactorForm", () => {
  it("sends the typed code", async () => {
    const action = vi.fn(async () => ({}));
    render(<SecondFactorForm action={action} />);
    await userEvent.type(screen.getByLabelText(/Code/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Bestätigen" }));
    const [, sent] = action.mock.calls[0] as unknown as [unknown, FormData];
    expect(sent.get("code")).toBe("123456");
  });

  it("shows an error and, once the login has to start again, only the way back", async () => {
    render(
      <SecondFactorForm
        action={async () => ({
          error: "Die Anmeldung ist abgelaufen.",
          restart: true,
        })}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Code/), "123456");
    await userEvent.click(screen.getByRole("button", { name: "Bestätigen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("abgelaufen");
    expect(screen.getByRole("link", { name: "Zur Anmeldung" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(screen.queryByLabelText(/Code/)).toBeNull();
  });
});
