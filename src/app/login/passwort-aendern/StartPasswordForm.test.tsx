import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { StartPasswordForm } from "./StartPasswordForm";

describe("StartPasswordForm", () => {
  it("asks for the own password twice, with the minimum length", () => {
    render(<StartPasswordForm action={vi.fn()} minLength={12} />);

    expect(screen.getByText(/mindestens 12 Zeichen/)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^Neues Passwort/, {
        selector: "input[name=password]",
      }),
    ).toHaveAttribute("minlength", "12");
    expect(screen.getByLabelText(/wiederholen/)).toBeRequired();
    expect(
      screen.getByRole("button", { name: "Passwort setzen und weiter" }),
    ).toBeInTheDocument();
  });
});
