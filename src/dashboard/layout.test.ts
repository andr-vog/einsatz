import { describe, expect, it } from "vitest";
import {
  addWidget,
  compact,
  GRID_COLUMNS,
  INVALID_LAYOUT,
  MAX_WIDGETS,
  moveWidget,
  parseLayout,
  readingOrder,
  removeWidget,
  resizeWidget,
  STANDARD_LAYOUT,
  updateSettings,
  WIDGET_INFO,
  WIDGET_KINDS,
  type Widget,
} from "./layout";

const box = (id: string, x: number, y: number, w: number, h: number) =>
  ({
    id,
    kind: "uhr",
    x,
    y,
    w,
    h,
    settings: {},
  }) as Widget;

const at = (widgets: Widget[]) =>
  Object.fromEntries(widgets.map((w) => [w.id, [w.x, w.y, w.w, w.h]]));

describe("the Standard layout", () => {
  it("passes its own schema check unchanged", () => {
    expect(parseLayout(STANDARD_LAYOUT)).toEqual(STANDARD_LAYOUT);
  });

  it("has every Baustein inside the grid without overlapping", () => {
    for (const w of STANDARD_LAYOUT.widgets) {
      expect(w.x + w.w).toBeLessThanOrEqual(GRID_COLUMNS);
    }
    expect(compact(STANDARD_LAYOUT.widgets)).toEqual(STANDARD_LAYOUT.widgets);
  });
});

describe("compact", () => {
  it("moves Bausteine up into free rows", () => {
    expect(at(compact([box("a", 0, 5, 4, 2)]))).toEqual({ a: [0, 0, 4, 2] });
  });

  it("pushes an overlapping Baustein below the one that comes first", () => {
    expect(at(compact([box("a", 0, 0, 6, 2), box("b", 3, 1, 6, 2)]))).toEqual({
      a: [0, 0, 6, 2],
      b: [3, 2, 6, 2],
    });
  });

  it("keeps Bausteine side by side in the same row", () => {
    expect(at(compact([box("a", 0, 0, 6, 2), box("b", 6, 0, 6, 2)]))).toEqual({
      a: [0, 0, 6, 2],
      b: [6, 0, 6, 2],
    });
  });

  it("keeps the pinned Baustein where it is and moves the others away", () => {
    expect(
      at(compact([box("a", 0, 0, 6, 2), box("b", 0, 1, 6, 2)], "b")),
    ).toEqual({ a: [0, 3, 6, 2], b: [0, 1, 6, 2] });
  });

  it("keeps the order of the list", () => {
    expect(
      compact([box("b", 0, 3, 1, 1), box("a", 0, 0, 1, 1)]).map((w) => w.id),
    ).toEqual(["b", "a"]);
  });
});

describe("moveWidget", () => {
  it("swaps two stacked Bausteine when the upper one is dragged below", () => {
    const widgets = [box("a", 0, 0, 6, 2), box("b", 0, 2, 6, 2)];
    expect(at(moveWidget(widgets, "a", 0, 3))).toEqual({
      a: [0, 2, 6, 2],
      b: [0, 0, 6, 2],
    });
  });

  it("keeps a Baustein inside the 12 columns", () => {
    expect(at(moveWidget([box("a", 0, 0, 4, 2)], "a", 11, 0))).toEqual({
      a: [8, 0, 4, 2],
    });
    expect(at(moveWidget([box("a", 4, 0, 4, 2)], "a", -3, -2))).toEqual({
      a: [0, 0, 4, 2],
    });
  });

  it("moves it into a free place beside another", () => {
    const widgets = [box("a", 0, 0, 6, 2), box("b", 0, 2, 6, 2)];
    expect(at(moveWidget(widgets, "b", 6, 0))).toEqual({
      a: [0, 0, 6, 2],
      b: [6, 0, 6, 2],
    });
  });
});

describe("resizeWidget", () => {
  it("grows a Baustein and pushes the one below down", () => {
    const widgets = [box("a", 0, 0, 6, 2), box("b", 0, 2, 6, 2)];
    expect(at(resizeWidget(widgets, "a", 8, 4))).toEqual({
      a: [0, 0, 8, 4],
      b: [0, 4, 6, 2],
    });
  });

  it("is not smaller than its kind allows and not wider than the grid", () => {
    const { min } = WIDGET_INFO.uhr;
    expect(at(resizeWidget([box("a", 6, 0, 4, 2)], "a", 0, 0))).toEqual({
      a: [6, 0, min.w, min.h],
    });
    expect(at(resizeWidget([box("a", 6, 0, 4, 2)], "a", 20, 2))).toEqual({
      a: [6, 0, 6, 2],
    });
  });
});

describe("addWidget", () => {
  it("appends a new Baustein below the others with its default size and settings", () => {
    const widgets = addWidget([box("uhr-1", 0, 0, 12, 3)], "fahrzeuge");
    expect(widgets[1]).toEqual({
      id: "fahrzeuge-1",
      kind: "fahrzeuge",
      x: 0,
      y: 3,
      ...WIDGET_INFO.fahrzeuge.size,
      settings: WIDGET_INFO.fahrzeuge.defaults,
    });
  });

  it("numbers a second Baustein of the same kind", () => {
    expect(addWidget([box("uhr-1", 0, 0, 2, 2)], "uhr")[1].id).toBe("uhr-2");
  });

  it("does not share the default settings between Bausteine", () => {
    const [a] = addWidget([], "fahrzeuge");
    if (a.kind !== "fahrzeuge") throw new Error("kind");
    a.settings.states.push(3);
    expect(WIDGET_INFO.fahrzeuge.defaults.states).toEqual([]);
  });

  it("adds nothing beyond the limit", () => {
    const full = Array.from({ length: MAX_WIDGETS }, (_, i) =>
      box(`uhr-${i + 1}`, 0, i, 1, 1),
    );
    expect(addWidget(full, "uhr")).toHaveLength(MAX_WIDGETS);
  });
});

describe("removeWidget and updateSettings", () => {
  it("removes a Baustein and lets the others move up", () => {
    const widgets = [box("a", 0, 0, 6, 2), box("b", 0, 2, 6, 2)];
    expect(at(removeWidget(widgets, "a"))).toEqual({ b: [0, 0, 6, 2] });
  });

  it("replaces the settings of one Baustein", () => {
    const widgets = addWidget([], "etb");
    const [etb] = updateSettings(widgets, "etb-1", { count: 5, show: "funk" });
    expect(etb.settings).toEqual({ count: 5, show: "funk" });
  });
});

describe("readingOrder", () => {
  it("sorts by row, then column", () => {
    expect(
      readingOrder([
        box("c", 0, 4, 1, 1),
        box("b", 6, 0, 1, 1),
        box("a", 0, 0, 1, 1),
      ]).map((w) => w.id),
    ).toEqual(["a", "b", "c"]);
  });
});

describe("parseLayout", () => {
  const valid = (widget: object) => ({
    widgets: [{ id: "x-1", x: 0, y: 0, w: 4, h: 2, ...widget }],
  });

  it("fills missing settings from the defaults of the kind", () => {
    for (const kind of WIDGET_KINDS) {
      expect(parseLayout(valid({ kind })).widgets[0].settings).toEqual(
        WIDGET_INFO[kind].defaults,
      );
    }
  });

  it("drops unknown fields", () => {
    const parsed = parseLayout(
      valid({ kind: "etb", evil: 1, settings: { count: 3, script: "x" } }),
    );
    expect(parsed.widgets[0]).toEqual({
      id: "x-1",
      kind: "etb",
      x: 0,
      y: 0,
      w: 4,
      h: 2,
      settings: { count: 3, show: "alle" },
    });
  });

  it("resolves overlaps", () => {
    const parsed = parseLayout({
      widgets: [
        { id: "a", kind: "uhr", x: 0, y: 0, w: 4, h: 2 },
        { id: "b", kind: "uhr", x: 0, y: 0, w: 4, h: 2 },
      ],
    });
    expect(at(parsed.widgets)).toEqual({ a: [0, 0, 4, 2], b: [0, 2, 4, 2] });
  });

  it("de-duplicates status lists", () => {
    const parsed = parseLayout(
      valid({ kind: "statusuebersicht", settings: { states: [3, 3, 4] } }),
    );
    expect(parsed.widgets[0].settings).toEqual({ states: [3, 4] });
  });

  it("keeps a fixed map view", () => {
    const view = { lat: 48.9, lng: 9.2, zoom: 14 };
    expect(
      parseLayout(valid({ kind: "lagekarte", settings: { view } })).widgets[0]
        .settings,
    ).toEqual({ view, areas: true, overlays: true });
  });

  it.each([
    ["no object", null],
    ["no list of Bausteine", { widgets: {} }],
    ["too many Bausteine", { widgets: Array(MAX_WIDGETS + 1).fill(null) }],
    ["an unknown kind", valid({ kind: "karte" })],
    ["a bad ID", valid({ kind: "uhr", id: "<b>" })],
    [
      "a duplicate ID",
      {
        widgets: [
          { id: "a", kind: "uhr", x: 0, y: 0, w: 1, h: 1 },
          { id: "a", kind: "uhr", x: 1, y: 0, w: 1, h: 1 },
        ],
      },
    ],
    ["a Baustein beyond column 12", valid({ kind: "uhr", x: 10 })],
    ["a fractional position", valid({ kind: "uhr", y: 1.5 })],
    ["a zero width", valid({ kind: "uhr", w: 0 })],
    ["settings that are no object", valid({ kind: "etb", settings: "x" })],
    [
      "an unknown FMS status",
      valid({ kind: "fahrzeuge", settings: { states: [5] } }),
    ],
    ["an unknown sort", valid({ kind: "fahrzeuge", settings: { sort: "x" } })],
    ["too many ETB entries", valid({ kind: "etb", settings: { count: 1000 } })],
    [
      "a long filter text",
      valid({ kind: "fahrzeuge", settings: { vehicleType: "x".repeat(101) } }),
    ],
    [
      "a non-boolean switch",
      valid({ kind: "staerke", settings: { stations: "ja" } }),
    ],
    [
      "a map view off the globe",
      valid({
        kind: "lagekarte",
        settings: { view: { lat: 91, lng: 0, zoom: 10 } },
      }),
    ],
    [
      "a map view beyond the tiles",
      valid({
        kind: "lagekarte",
        settings: { view: { lat: 48, lng: 9, zoom: 30 } },
      }),
    ],
    [
      "a map view that is no object",
      valid({ kind: "lagekarte", settings: { view: "Stuttgart" } }),
    ],
    [
      "an unknown note size",
      valid({ kind: "notiz", settings: { size: "xl" } }),
    ],
  ])("rejects %s", (_, value) => {
    expect(() => parseLayout(value)).toThrow(INVALID_LAYOUT);
  });
});
