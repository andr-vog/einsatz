import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@/test/render";
import { MapControls } from "./MapControls";

function renderControls(
  over: Partial<React.ComponentProps<typeof MapControls>> = {},
) {
  const props = {
    onReturnToDefault: vi.fn(),
    canReturnToDefault: true,
    ...over,
  };
  render(<MapControls {...props} />);
  return props;
}

const column = () => screen.getByRole("group", { name: "Kartenknöpfe" });

describe("MapControls", () => {
  it("holds only the return to the default view", () => {
    renderControls();
    expect(
      within(column())
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Zum Standard-Ausschnitt zurück"]);
  });

  it("says on hover what the lock does", async () => {
    renderControls({ onToggleLock: vi.fn() });
    await userEvent.hover(
      screen.getByRole("button", { name: "Karte sperren" }),
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Sperren: Die Karte springt nicht mehr von sich aus.",
    );
  });

  it("returns to the default view", async () => {
    const { onReturnToDefault } = renderControls();
    await userEvent.click(
      screen.getByRole("button", { name: "Zum Standard-Ausschnitt zurück" }),
    );
    expect(onReturnToDefault).toHaveBeenCalled();
  });

  it("disables the return without a default view", () => {
    renderControls({ canReturnToDefault: false });
    expect(
      screen.getByRole("button", { name: "Zum Standard-Ausschnitt zurück" }),
    ).toBeDisabled();
  });

  it("offers the lock where the map can jump on its own, and shows whether it is locked", async () => {
    const onToggleLock = vi.fn();
    const { rerender } = render(
      <MapControls
        onReturnToDefault={vi.fn()}
        canReturnToDefault
        onToggleLock={onToggleLock}
      />,
    );
    const lock = within(column()).getByRole("button", {
      name: "Karte sperren",
    });
    expect(lock).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(lock);
    expect(onToggleLock).toHaveBeenCalled();

    rerender(
      <MapControls
        onReturnToDefault={vi.fn()}
        canReturnToDefault
        locked
        onToggleLock={onToggleLock}
      />,
    );
    expect(
      within(column()).getByRole("button", { name: "Karte entsperren" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
