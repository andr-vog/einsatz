import { describe, expect, it } from "vitest";
import type { SymbolIncident } from "@/incidents/incident";
import { type StatefulSymbol, toPlacedSymbols } from "./placed-symbols";
import { sitePinDataUrl } from "./site-pin";
import { aStatefulSymbol } from "./symbol.fixtures";
import { renderMapSymbol } from "./tactical-symbol";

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

  it("sizes the sign at the common map scale", () => {
    const [placed] = toPlacedSymbols([symbol()], NOW);
    expect(placed.iconSize).toEqual(
      renderMapSymbol(symbol().composition)?.iconSize,
    );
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

  it("puts the number of vehicles under the Kartenzeichen of a Bereitstellungsraum", () => {
    const detailOf = (vehicles: number) =>
      toPlacedSymbols(
        [symbol({ stagingRoom: { name: "BR Nord", vehicles } })],
        NOW,
      )[0].detail;
    expect(detailOf(3)).toBe("3 Fahrzeuge im Raum");
    expect(detailOf(1)).toBe("1 Fahrzeug im Raum");
    expect(detailOf(0)).toBe("kein Fahrzeug im Raum");
    expect(toPlacedSymbols([symbol()], NOW)[0].detail).toBeUndefined();
  });

  it("names the Kartenzeichen of a Bereitstellungsraum after the room unless it has a Bezeichnung", () => {
    const labelOf = (text: string | undefined) =>
      toPlacedSymbols(
        [
          symbol({
            composition: { grundzeichen: "stelle", text },
            stagingRoom: { name: "BR Nord", vehicles: 0 },
          }),
        ],
        NOW,
      )[0].label;
    expect(labelOf(undefined)).toBe("BR Nord");
    expect(labelOf("BR 1")).toBe("BR 1");
  });

  it("names the Kartenzeichen of an UHS after it and puts its Belegung below", () => {
    const [placed] = toPlacedSymbols(
      [
        symbol({
          composition: { grundzeichen: "stelle" },
          uhs: { name: "UHS Nord", detail: "7 Patienten · 3 Plätze frei" },
        }),
      ],
      NOW,
    );
    expect(placed.label).toBe("UHS Nord");
    expect(placed.detail).toBe("7 Patienten · 3 Plätze frei");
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
            assigned: true,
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

  it("dims a chosen Kartenzeichen whose Einsatz is closed and keeps its sign", () => {
    const [placed] = toPlacedSymbols(
      [
        symbol({
          incident: {
            number: 3,
            title: "Verletzter Läufer",
            callSigns: [],
            assigned: false,
            closed: true,
            ownsSite: false,
          },
        }),
      ],
      NOW,
    );
    expect(placed.opacity).toBe(0.4);
    expect(placed.pin).toBeNull();
    expect(placed.iconUrl).toBe(toPlacedSymbols([symbol()], NOW)[0].iconUrl);
  });

  const ownSite = (over: Partial<SymbolIncident> = {}) =>
    symbol({
      composition: { grundzeichen: "anlass", text: "E 3" },
      incident: {
        number: 3,
        title: "Verletzter Läufer",
        callSigns: [],
        assigned: false,
        closed: false,
        ownsSite: true,
        ...over,
      },
    });

  it("shows an own Einsatzstelle as a pin instead of the sign „Anlass, Ereignis“", () => {
    const [placed] = toPlacedSymbols([ownSite()], NOW);
    expect(placed.pin).toBe("unerledigt");
    expect(placed.iconUrl).toBe(sitePinDataUrl("unerledigt"));
    expect(placed.iconSize).toBeUndefined();
    expect(placed.label).toBe("E 3 Verletzter Läufer");
  });

  it("colours the pin by the state of the Einsatz", () => {
    const [open, assigned, closed] = toPlacedSymbols(
      [
        ownSite(),
        ownSite({ assigned: true, callSigns: ["RK 83/1"] }),
        ownSite({ closed: true }),
      ],
      NOW,
    );
    expect(open.pin).toBe("unerledigt");
    expect(assigned.pin).toBe("laufend");
    expect(assigned.detail).toBe("RK 83/1");
    expect(closed.pin).toBe("abgeschlossen");
    expect(closed.iconUrl).toBe(sitePinDataUrl("abgeschlossen"));
  });

  it("shows the grey pin of a closed Einsatz at full opacity: the colour says it", () => {
    const [placed] = toPlacedSymbols([ownSite({ closed: true })], NOW);
    expect(placed.opacity).toBe(1);
  });

  it("labels the pin only „E 3“ on a Ansichtslink", () => {
    const [placed] = toPlacedSymbols(
      [ownSite({ title: null, assigned: true })],
      NOW,
    );
    expect(placed).toMatchObject({ label: "E 3", pin: "laufend" });
  });

  it("gives other Kartenzeichen no pin", () => {
    expect(toPlacedSymbols([symbol()], NOW)[0].pin).toBeNull();
  });

  it("gives a Kartenzeichen without tactical sign no icon, so its box is the marker", () => {
    const [placed] = toPlacedSymbols(
      [symbol({ composition: { text: "Zugtrupp" } })],
      NOW,
    );
    expect(placed.iconUrl).toBeNull();
    expect(placed.iconSize).toBeUndefined();
    expect(placed.label).toBe("Zugtrupp");
  });
});
