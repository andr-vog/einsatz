import L from "leaflet";
import { describe, expect, it } from "vitest";
import { mountPlainLeafletMap } from "./leaflet-map.fixtures";
import { createTrackLayers } from "./leaflet-tracks";

function lines(map: L.Map) {
  const found: L.Polyline[] = [];
  map.eachLayer((layer) => {
    if (layer instanceof L.Polyline) found.push(layer);
  });
  return found;
}

const track = (color: string, n = 2) => ({
  id: color,
  color,
  points: Array.from({ length: n }, (_, i) => ({
    lat: 53.55 + i / 100,
    lng: 9.99,
  })),
});

describe("Fahrzeugspuren on the map", () => {
  it("draws each Spur as a line in its colour that takes no clicks", () => {
    const { map } = mountPlainLeafletMap();
    const tracks = createTrackLayers(map);

    tracks.set([track("#1f77b4"), track("#d62728", 3)]);

    expect(
      lines(map).map((l) => [l.options.color, l.getLatLngs().length]),
    ).toEqual([
      ["#1f77b4", 2],
      ["#d62728", 3],
    ]);
    expect(lines(map).every((l) => l.options.interactive === false)).toBe(true);
  });

  it("replaces the Spuren on every set, and draws none for a single point", () => {
    const { map } = mountPlainLeafletMap();
    const tracks = createTrackLayers(map);
    tracks.set([track("#1f77b4"), track("#d62728")]);

    tracks.set([track("#2ca02c"), track("#9467bd", 1)]);

    expect(lines(map).map((l) => l.options.color)).toEqual(["#2ca02c"]);
  });
});
