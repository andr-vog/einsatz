import { describe, expect, it } from "vitest";
import {
  bkgAttribution,
  isMapStyleId,
  isTileSource,
  lglAttribution,
  mapStyles,
  mapTileUrl,
} from "./tiles";

describe("mapTileUrl", () => {
  it("loads every tile from the app, the source chosen per layer", () => {
    expect(mapTileUrl()).toBe("/kacheln/{source}/{z}/{x}/{y}.png");
  });

  it("puts the tiles of a view link under the link's own path", () => {
    expect(mapTileUrl("/view/abc")).toBe(
      "/view/abc/kacheln/{source}/{z}/{x}/{y}.png",
    );
  });
});

describe("mapStyles", () => {
  it("offers Karte, Karte grau, Gelände and Luftbild, the Karte first", () => {
    expect(mapStyles().map((style) => style.id)).toEqual([
      "karte",
      "grau",
      "gelaende",
      "luftbild",
    ]);
  });

  it("only uses sources the tile proxy knows", () => {
    for (const style of mapStyles()) {
      for (const layer of style.layers) {
        expect(isTileSource(layer.source)).toBe(true);
      }
    }
  });

  it("credits each layer as its licence asks", () => {
    const [karte, grau, gelaende, luftbild] = mapStyles();
    for (const layer of [...karte.layers, ...grau.layers, ...gelaende.layers]) {
      expect(layer.attribution).toBe(bkgAttribution());
    }
    for (const layer of luftbild.layers) {
      expect(layer.attribution).toBe(lglAttribution());
    }
  });
});

describe("attributions", () => {
  it("names BKG, the year and CC BY 4.0 for basemap.de", () => {
    const credit = bkgAttribution(2026);
    expect(credit).toContain("© GeoBasis-DE / ");
    expect(credit).toContain(">BKG</a> (2026)");
    expect(credit).toContain(">CC BY 4.0</a>");
  });

  it("names the LGL, the year and dl-de/by-2-0 for the aerial images", () => {
    const credit = lglAttribution(2026);
    expect(credit).toContain(">LGL-BW</a> (2026)");
    expect(credit).toContain(">dl-de/by-2-0</a>");
  });
});

describe("guards", () => {
  it("knows only its own sources and styles", () => {
    expect(isTileSource("basemap")).toBe(true);
    expect(isTileSource("maptiler")).toBe(false);
    expect(isMapStyleId("luftbild")).toBe(true);
    expect(isMapStyleId("grau")).toBe(true);
    expect(isMapStyleId("satellit")).toBe(false);
  });
});
