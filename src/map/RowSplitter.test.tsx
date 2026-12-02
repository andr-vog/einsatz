import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@/test/render";
import { RowSplitter } from "./RowSplitter";

const splitter = () =>
  screen.getByRole("separator", { name: "Höhe der Einsatzleiste" });

describe("RowSplitter", () => {
  it("states the current height", () => {
    render(
      <RowSplitter
        label="Höhe der Einsatzleiste"
        height={240}
        min={120}
        max={600}
        onChange={vi.fn()}
      />,
    );

    expect(splitter()).toHaveAttribute("aria-orientation", "horizontal");
    expect(splitter()).toHaveAttribute("aria-valuenow", "240");
  });

  it("grows the row below when dragged up and shrinks it when dragged down", () => {
    const onChange = vi.fn();
    render(
      <RowSplitter
        label="Höhe der Einsatzleiste"
        height={240}
        min={120}
        max={600}
        onChange={onChange}
      />,
    );

    fireEvent.pointerDown(splitter(), { clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(splitter(), { clientY: 440, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(300);
    fireEvent.pointerMove(splitter(), { clientY: 900, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(120);
    fireEvent.pointerUp(splitter(), { pointerId: 1 });
    onChange.mockClear();
    fireEvent.pointerMove(splitter(), { clientY: 100, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("changes the height with the arrow keys, within its bounds", async () => {
    const onChange = vi.fn();
    render(
      <RowSplitter
        label="Höhe der Einsatzleiste"
        height={590}
        min={120}
        max={600}
        onChange={onChange}
      />,
    );

    splitter().focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(onChange).toHaveBeenLastCalledWith(600);
    await userEvent.keyboard("{ArrowDown}");
    expect(onChange).toHaveBeenLastCalledWith(566);
  });
});
