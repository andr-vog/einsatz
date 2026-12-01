import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { MainWindowMissing } from "./MainWindowMissing";

describe("MainWindowMissing", () => {
  it("covers the map window and offers to close it", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    render(<MainWindowMissing />);

    expect(
      screen.getByRole("dialog", { name: "Kein Hauptfenster" }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Fenster schließen" }),
    );
    expect(close).toHaveBeenCalled();
    close.mockRestore();
  });
});
