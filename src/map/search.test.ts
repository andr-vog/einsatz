import { describe, expect, it } from "vitest";
import {
  type SearchableSymbol,
  searchFrameOperationObjects,
  shouldGeocode,
} from "./search";

describe("shouldGeocode", () => {
  it("suppresses queries shorter than 3 characters (after trim)", () => {
    expect(shouldGeocode("ha")).toBe(false);
    expect(shouldGeocode("  ha  ")).toBe(false);
    expect(shouldGeocode("ham")).toBe(true);
  });

  it.each([
    "53.55108, 9.99368",
    "53° 33,065′ N, 9° 59,621′ O",
    "32U NE 65833 34035",
    "32U 565833 5934035",
  ])("leaves the coordinate %j to the map, without the geocoder", (q) => {
    expect(shouldGeocode(q)).toBe(false);
  });

  it("does not hand a What3Words address with /// to the geocoder", () => {
    expect(shouldGeocode("///gefüllt.kleiner.nachmittag")).toBe(false);
  });

  it("still geocodes three words without ///, which may be an address", () => {
    expect(shouldGeocode("Joh.Seb.Bach")).toBe(true);
    expect(shouldGeocode("gefüllt.kleiner.nachmittag")).toBe(true);
  });

  it("geocodes whole numbers, which may be a house number", () => {
    expect(shouldGeocode("12/3")).toBe(true);
  });
});

const symbols: SearchableSymbol[] = [
  {
    id: "s1",
    composition: { text: "Rotkreuz Musterstadt 83/1" },
    lat: 1,
    lng: 2,
  },
  { id: "s2", composition: {}, lat: 3, lng: 4 },
];

describe("searchFrameOperationObjects", () => {
  it("returns nothing for an empty query", () => {
    expect(searchFrameOperationObjects("  ", symbols)).toEqual([]);
  });

  it("matches a Kartenzeichen by Bezeichnung, case-insensitive substring", () => {
    const results = searchFrameOperationObjects("musterstadt", symbols);
    expect(results).toContainEqual({
      id: "s1",
      label: "Rotkreuz Musterstadt 83/1",
      lat: 1,
      lng: 2,
    });
  });

  it("does not match a Kartenzeichen without a Bezeichnung", () => {
    expect(
      searchFrameOperationObjects("83", symbols).some((r) => r.id === "s2"),
    ).toBe(false);
  });
});
