import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/render";
import { StepUp, type StepUpProps } from "./StepUp";

function renderStepUp(overrides: Partial<StepUpProps> = {}) {
  const props: StepUpProps = {
    hasTotp: true,
    passkeys: true,
    onPasskeyOptions: vi.fn(async () => ({})),
    onPasskey: vi.fn(async () => ({})),
    onTotp: vi.fn(async () => ({})),
    ...overrides,
  };
  render(<StepUp {...props} />);
  return props;
}

describe("StepUp", () => {
  it("confirms with the code of the authenticator app and shows a wrong one", async () => {
    const props = renderStepUp({
      onTotp: vi.fn(async () => ({ error: "Der Code stimmt nicht." })),
    });
    await userEvent.type(
      screen.getByLabelText(/Code aus der Authenticator-App/),
      "123456",
    );
    await userEvent.click(screen.getByRole("button", { name: "Bestätigen" }));
    await waitFor(() => expect(props.onTotp).toHaveBeenCalledWith("123456"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Der Code stimmt nicht.",
    );
  });

  it("offers no code without an authenticator app, but a way to a passkey", () => {
    renderStepUp({ hasTotp: false });
    expect(
      screen.queryByLabelText(/Code aus der Authenticator-App/),
    ).toBeNull();
    expect(screen.getByRole("link", { name: /einen anlegen/ })).toHaveAttribute(
      "href",
      "/account",
    );
  });

  it("leads to the account when the server has no passkeys and the account no app", () => {
    renderStepUp({ hasTotp: false, passkeys: false });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/Authenticator-App ein/)).toBeVisible();
    expect(screen.getByRole("link", { name: "„Konto“" })).toHaveAttribute(
      "href",
      "/account",
    );
  });
});
