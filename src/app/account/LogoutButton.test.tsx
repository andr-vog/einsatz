import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@/test/render";

const confirmLogout = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/offline/service-worker", () => ({ confirmLogout }));

import { LogoutButton } from "./LogoutButton";

afterEach(() => vi.clearAllMocks());

describe("LogoutButton", () => {
  it("logs out once the device may lose what still waits", async () => {
    const action = vi.fn(async () => {});
    render(<LogoutButton action={action} />);

    await act(() =>
      userEvent.click(screen.getByRole("button", { name: "Abmelden" })),
    );

    expect(confirmLogout).toHaveBeenCalled();
    expect(action).toHaveBeenCalled();
  });

  it("stays signed in when asked not to drop waiting entries", async () => {
    confirmLogout.mockReturnValueOnce(false);
    const action = vi.fn(async () => {});
    render(<LogoutButton action={action} />);

    await userEvent.click(screen.getByRole("button", { name: "Abmelden" }));

    expect(action).not.toHaveBeenCalled();
  });
});
