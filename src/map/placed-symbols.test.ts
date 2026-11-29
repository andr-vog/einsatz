import { describe, expect, it } from "vitest";
import { type StatefulSymbol, toPlacedSymbols } from "./placed-symbols";
import { aStatefulSymbol } from "./symbol.fixtures";

const NOW = new Date("2026-07-04T12:00:00Z").getTime();

const symbol = (over: Partial<StatefulSymbol> = {}) =>
  aStatefulSymbol({
    lat: 53.55,
    lng: 9.99,
    composition: {
      grundzeichen: "ortsfeste-stelle",
      organisation: "feuerwehr",
    },
    ...over,
  });

describe("toPlacedSymbols", () => {
  it("renders an icon data URL and keeps position", () => {
    const [placed] = toPlacedSymbols([symbol()], NOW);
    expect(placed).toMatchObject({ id: "s1", lat: 53.55, lng: 9.99 });
    expect(placed.iconUrl).toMatch(/^data:/);
  });

  it("exposes the Bezeichnung (text) as the marker label", () => {
    const [withText] = toPlacedSymbols(
      [
        symbol({
          composition: { grundzeichen: "ortsfeste-stelle", text: "83/1" },
        }),
      ],
      NOW,
    );
    expect(withText.label).toBe("83/1");
    const [withoutText] = toPlacedSymbols([symbol()], NOW);
    expect(withoutText.label).toBeUndefined();
  });

  it("shows a manual symbol at full opacity", () => {
    const [placed] = toPlacedSymbols(
      [symbol({ positionSource: "manual" })],
      NOW,
    );
    expect(placed.opacity).toBe(1);
  });

  it("dims a stale Traccar symbol and keeps a fresh one full", () => {
    const stale = symbol({
      id: "old",
      positionSource: "traccar",
      reportedAt: new Date(NOW - 10 * 60 * 1000),
    });
    const fresh = symbol({
      id: "new",
      positionSource: "traccar",
      reportedAt: new Date(NOW - 30 * 1000),
    });
    const [placedStale, placedFresh] = toPlacedSymbols([stale, fresh], NOW);
    expect(placedStale.opacity).toBe(0.4);
    expect(placedFresh.opacity).toBe(1);
  });

  it("gives a labelled symbol its Live-Punkt", () => {
    const [manual, live, stale] = toPlacedSymbols(
      [
        symbol({ composition: { text: "A" } }),
        symbol({
          composition: { text: "B" },
          positionSource: "traccar",
          reportedAt: new Date(NOW - 30 * 1000),
        }),
        symbol({
          composition: { text: "C" },
          positionSource: "traccar",
          reportedAt: new Date(NOW - 10 * 60 * 1000),
        }),
      ],
      NOW,
    );
    expect([manual.live, live.live, stale.live]).toEqual([
      "none",
      "live",
      "stale",
    ]);
  });

  it("passes on the status of a linked vehicle", () => {
    const [placed] = toPlacedSymbols(
      [symbol({ vehicle: { status: 3, speechRequest: 5 } })],
      NOW,
    );
    expect(placed.vehicle).toEqual({ status: 3, speechRequest: 5 });
    expect(toPlacedSymbols([symbol()], NOW)[0].vehicle).toBeNull();
  });

  it("labels an Einsatzstelle with its Einsatz and lists its vehicles below", () => {
    const [placed] = toPlacedSymbols(
      [
        symbol({
          composition: { grundzeichen: "anlass", text: "E 3" },
          incident: {
            number: 3,
            title: "Verletzter Läufer",
            callSigns: ["RK 83/1"],
            closed: false,
            ownsSite: true,
          },
        }),
      ],
      NOW,
    );
    expect(placed).toMatchObject({
      label: "E 3 Verletzter Läufer",
      detail: "RK 83/1",
      opacity: 1,
    });
  });

  it("dims the Einsatzstelle of a closed Einsatz", () => {
    const [placed] = toPlacedSymbols(
      [
        symbol({
          incident: {
            number: 3,
            title: "Verletzter Läufer",
            callSigns: [],
            closed: true,
            ownsSite: true,
          },
        }),
      ],
      NOW,
    );
    expect(placed.opacity).toBe(0.4);
  });

  it("gives a Kartenzeichen without tactical sign no icon, so its box is the marker", () => {
    const [placed] = toPlacedSymbols(
      [symbol({ composition: { text: "Zugtrupp" } })],
      NOW,
    );
    expect(placed.iconUrl).toBeNull();
    expect(placed.label).toBe("Zugtrupp");
  });
});
