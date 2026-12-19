import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@/test/render";
import { DashboardGrid, GAP, ROW_HEIGHT } from "./DashboardGrid";
import type { Widget } from "./layout";

const clock = (id: string, x: number, y: number, w = 4, h = 2) =>
  ({ id, kind: "uhr", x, y, w, h, settings: {} }) as Widget;
const etb = (id: string, x: number, y: number) =>
  ({
    id,
    kind: "etb",
    x,
    y,
    w: 6,
    h: 4,
    settings: { count: 5, show: "alle" },
  }) as Widget;

function show(widgets: Widget[], editing = false) {
  const onChange = vi.fn();
  const onEditSettings = vi.fn();
  const onRemove = vi.fn();
  const result = render(
    <DashboardGrid
      widgets={widgets}
      editing={editing}
      onChange={onChange}
      onEditSettings={onEditSettings}
      onRemove={onRemove}
      renderContent={(w) => <p>Inhalt {w.id}</p>}
    />,
  );
  return { ...result, onChange, onEditSettings, onRemove };
}

const position = (id: string) => {
  const style = (document.querySelector(`[data-widget="${id}"]`) as HTMLElement)
    .style;
  return ["--x", "--y", "--w", "--h"].map((p) => style.getPropertyValue(p));
};

describe("DashboardGrid", () => {
  it("places each Baustein on its cells with its label and content", () => {
    show([clock("uhr-1", 2, 1), etb("etb-1", 6, 0)]);
    expect(position("uhr-1")).toEqual(["3", "2", "4", "2"]);
    expect(screen.getByRole("region", { name: "Uhr" })).toHaveTextContent(
      "Inhalt uhr-1",
    );
    expect(screen.getByRole("region", { name: "ETB" })).toBeInTheDocument();
  });

  it("names each Baustein in normal case, not in capitals", () => {
    show([clock("uhr-1", 0, 0)]);
    expect(screen.getByText("Uhr")).not.toHaveStyle({
      textTransform: "uppercase",
    });
  });

  it("lists the Bausteine in reading order, as they stand on a phone", () => {
    show([clock("uhr-2", 0, 4), clock("uhr-1", 6, 0)]);
    expect(
      [...document.querySelectorAll("[data-widget]")].map((e) =>
        e.getAttribute("data-widget"),
      ),
    ).toEqual(["uhr-1", "uhr-2"]);
  });

  it("offers no editing outside the edit mode", () => {
    show([clock("uhr-1", 0, 0)]);
    expect(
      screen.queryByRole("button", { name: /verschieben/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /einstellen/ }),
    ).not.toBeInTheDocument();
  });

  it("moves a Baustein with the arrow keys and resizes it with Shift", () => {
    const { onChange } = show([clock("uhr-1", 0, 0)], true);
    const grip = screen.getByRole("button", { name: /Uhr verschieben/ });

    fireEvent.keyDown(grip, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith([clock("uhr-1", 1, 0)]);

    fireEvent.keyDown(grip, { key: "ArrowDown", shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith([clock("uhr-1", 0, 0, 4, 3)]);

    fireEvent.keyDown(grip, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("opens the settings and removes a Baustein", () => {
    const { onEditSettings, onRemove } = show([clock("uhr-1", 0, 0)], true);
    fireEvent.click(screen.getByRole("button", { name: "Uhr einstellen" }));
    fireEvent.click(screen.getByRole("button", { name: "Uhr entfernen" }));
    expect(onEditSettings).toHaveBeenCalledWith("uhr-1");
    expect(onRemove).toHaveBeenCalledWith("uhr-1");
  });

  describe("with the mouse", () => {
    /** Ein Raster von 12 × 100 px Breite ohne Zoom. */
    function measure(container: HTMLElement) {
      const grid = container.querySelector(".dashboard-grid") as HTMLElement;
      const width = 12 * 100 - GAP;
      Object.defineProperty(grid, "clientWidth", { value: width });
      grid.getBoundingClientRect = () =>
        ({ width, height: 600, left: 0, top: 0 }) as DOMRect;
    }

    it("moves a Baustein by dragging its head and saves on release", () => {
      const { container, onChange } = show([clock("uhr-1", 0, 0)], true);
      measure(container);
      const head = container.querySelector(
        ".dashboard-widget__head",
      ) as HTMLElement;

      fireEvent.pointerDown(head, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(head, {
        clientX: 10 + 3 * 100,
        clientY: 10 + 2 * (ROW_HEIGHT + GAP),
      });
      expect(position("uhr-1")).toEqual(["4", "1", "4", "2"]);
      expect(onChange).not.toHaveBeenCalled();

      fireEvent.pointerUp(head);
      expect(onChange).toHaveBeenCalledWith([clock("uhr-1", 3, 0)]);
    });

    it("resizes a Baustein by dragging its corner", () => {
      const { container, onChange } = show([clock("uhr-1", 0, 0)], true);
      measure(container);
      const corner = container.querySelector(
        ".dashboard-widget__resize",
      ) as HTMLElement;

      fireEvent.pointerDown(corner, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(corner, {
        clientX: 200,
        clientY: ROW_HEIGHT + GAP,
      });
      fireEvent.pointerUp(corner);

      expect(onChange).toHaveBeenCalledWith([clock("uhr-1", 0, 0, 6, 3)]);
    });

    it("does not drag outside the edit mode", () => {
      const { container, onChange } = show([clock("uhr-1", 0, 0)]);
      measure(container);
      const head = container.querySelector(
        ".dashboard-widget__head",
      ) as HTMLElement;
      fireEvent.pointerDown(head, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(head, { clientX: 500, clientY: 0 });
      fireEvent.pointerUp(head);
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
