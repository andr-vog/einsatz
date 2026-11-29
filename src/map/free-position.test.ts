import { describe, expect, it } from "vitest";
import { freePosition, metersPerPixel } from "./free-position";

const CENTER = { lat: 48.9, lng: 9.19, zoom: 16 };

describe("freePosition", () => {
  it("takes the middle of the view while it is free", () => {
    expect(freePosition(CENTER, [])).toEqual({ lat: 48.9, lng: 9.19 });
    expect(freePosition(CENTER, [{ lat: 48.91, lng: 9.19 }])).toEqual({
      lat: 48.9,
      lng: 9.19,
    });
  });

  it("moves below an occupied middle, far enough that sign and box do not overlap", () => {
    const next = freePosition(CENTER, [{ lat: 48.9, lng: 9.19 }]);
    expect(next.lng).toBeCloseTo(9.19, 6);
    expect(next.lat).toBeLessThan(48.9);
    const pixels =
      ((48.9 - next.lat) * 111_320) / metersPerPixel(48.9, CENTER.zoom);
    expect(pixels).toBeCloseTo(60, 3);
  });

  it("finds a place for each of several new Kartenzeichen in turn, never on top of another", () => {
    const taken: { lat: number; lng: number }[] = [];
    for (let i = 0; i < 8; i++) taken.push(freePosition(CENTER, taken));
    const keys = new Set(
      taken.map((p) => `${p.lat.toFixed(7)},${p.lng.toFixed(7)}`),
    );
    expect(keys.size).toBe(8);
  });

  it("keeps the spacing in pixels, whatever the zoom", () => {
    const near = freePosition({ ...CENTER, zoom: 18 }, [CENTER]);
    const far = freePosition({ ...CENTER, zoom: 12 }, [CENTER]);
    expect(48.9 - far.lat).toBeGreaterThan(48.9 - near.lat);
  });
});
