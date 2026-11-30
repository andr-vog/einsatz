import { describe, expect, it } from "vitest";
import { formatMgrs, parseMgrs } from "./mgrs";
import { fromUtm, toUtm } from "./utm";
import type { LatLng } from "./view";

/** Reference values from the `mgrs` package (proj4js, 2.2.0). */
const REFERENCE: [number, number, string][] = [
  [53.55108, 9.99368, "32U NE 65833 34035"],
  [0, 0, "31N AA 66021 00000"],
  [-0.000001, 0.5, "31M BV 21723 99999"],
  [-0.5, 179.9999, "60M ZE 33954 44658"],
  [60.5, 4.5, "32V KN 52928 15548"],
  [60.5, 2.9, "31V DH 94506 07101"],
  [56, 3, "32V JH 26049 22336"],
  [56, 2.9999, "31V DC 99993 06079"],
  [63.999, 2.99, "31V DL 99510 96902"],
  [72, 3.5, "31X EV 17245 89004"],
  [78, 8, "31X FG 15914 63320"],
  [78, 9.5, "33X UG 72525 64359"],
  [78, 20, "33X XG 15914 63320"],
  [78, 21.5, "35X LG 72525 64359"],
  [78, 32, "35X PG 15914 63320"],
  [78, 33.5, "37X CG 72525 64359"],
  [-79.9, 0, "31C DM 41292 28062"],
  [83.9, 10, "33X VP 40754 19502"],
  [83.9999, -179.9, "1X DP 66170 28934"],
  [-80, -179, "1C DM 61235 17747"],
  [-33.8568, 151.2153, "56H LH 34900 52288"],
  [40.7484, -73.9857, "18T WL 85628 11322"],
];

/** Rough ground distance in metres between two nearby points. */
function metresBetween(a: LatLng, b: LatLng): number {
  const north = (b.lat - a.lat) * 111320;
  const east = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(north, east);
}

describe("formatMgrs", () => {
  it.each(REFERENCE)("names %f, %f as %s", (lat, lng, mgrs) => {
    expect(formatMgrs({ lat, lng })).toBe(mgrs);
  });

  it("puts 180° E into zone 1 like 180° W", () => {
    expect(formatMgrs({ lat: 0, lng: 180 })).toBe(
      formatMgrs({ lat: 0, lng: -180 }),
    );
    expect(formatMgrs({ lat: 0, lng: 180 })).toMatch(/^1N /);
  });

  it("cuts to the metre instead of rounding, so it stays in its 100-km square", () => {
    const position = fromUtm(32, true, 599999.6, 5934035.9);
    expect(formatMgrs(position)).toBe("32U NE 99999 34035");
  });

  it("has none north of 84° N or south of 80° S", () => {
    expect(formatMgrs({ lat: 84, lng: 10 })).toBeNull();
    expect(formatMgrs({ lat: -80.0001, lng: 10 })).toBeNull();
  });
});

describe("parseMgrs", () => {
  it.each(REFERENCE)(
    "finds %f, %f from %s within a metre",
    (lat, lng, mgrs) => {
      const position = parseMgrs(mgrs);
      expect(position).not.toBeNull();
      expect(metresBetween({ lat, lng }, position!)).toBeLessThan(1);
    },
  );

  it("puts the point into the middle of the square it names", () => {
    // From the `mgrs` package's toPoint; 1e-7 degrees is about a centimetre.
    const position = parseMgrs("32UNE6583334035")!;
    expect(position.lat).toBeCloseTo(53.5510780777696, 7);
    expect(position.lng).toBeCloseTo(9.993686444688574, 7);
    const coarse = parseMgrs("32UNE658340")!;
    expect(coarse.lat).toBeCloseTo(53.55120632107269, 7);
    expect(coarse.lng).toBeCloseTo(9.993938515240398, 7);
  });

  it("reads it with or without spaces and in lower case", () => {
    const expected = parseMgrs("32UNE6583334035");
    expect(parseMgrs("32U NE 65833 34035")).toEqual(expected);
    expect(parseMgrs(" 32 U NE 65833 34035 ")).toEqual(expected);
    expect(parseMgrs("32une6583334035")).toEqual(expected);
    expect(parseMgrs("32UNE 6583334035")).toEqual(expected);
  });

  it("takes three to five digits each for east and north, down to 100 m", () => {
    expect(parseMgrs("32U NE 658 340")).not.toBeNull();
    expect(parseMgrs("32U NE 6583 3403")).not.toBeNull();
  });

  it("picks the right 2000-km cycle of the row letters from the band", () => {
    const north = parseMgrs("33X VP 40754 19502")!;
    expect(north.lat).toBeCloseTo(83.9, 4);
    const south = parseMgrs("31C DM 41292 28062")!;
    expect(south.lat).toBeCloseTo(-79.9, 4);
    const equator = parseMgrs("31M BV 21723 99999")!;
    expect(equator.lat).toBeLessThan(0);
    expect(equator.lat).toBeGreaterThan(-0.0001);
  });

  it("matches toUtm in the Norwegian and Svalbard zones", () => {
    for (const [lat, lng] of [
      [60.5, 4.5],
      [78, 9.5],
      [78, 33.5],
    ]) {
      const utm = toUtm({ lat, lng })!;
      const position = parseMgrs(formatMgrs({ lat, lng })!)!;
      expect(toUtm(position)?.zone).toBe(utm.zone);
    }
  });

  it.each([
    ["", "empty"],
    ["32U", "without a square"],
    ["32U NE", "a square of 100 km without digits"],
    ["32U NE 6 3", "a square of 10 km"],
    ["32U NE 65 34", "a square of 1 km"],
    ["32UNE6534", "a square of 1 km without spaces"],
    ["32X NE 65833 34035", "zone 32X, which does not exist"],
    ["34X NE 65833 34035", "zone 34X, which does not exist"],
    ["36X NE 65833 34035", "zone 36X, which does not exist"],
    ["0U NE 65833 34035", "zone 0"],
    ["61U NE 65833 34035", "zone 61"],
    ["32I NE 65833 34035", "band I"],
    ["32A NE 65833 34035", "polar band A"],
    ["32Z NE 65833 34035", "polar band Z"],
    ["32U AE 65833 34035", "a column letter of another zone"],
    ["32U NW 65833 34035", "row letter W"],
    ["32U NE 6583 34035", "uneven digits"],
    ["32U NE 658331 340351", "six digits each"],
    ["32U NE 65833 34035 1", "a third number"],
    ["32P NE 65833 34035", "a band the square does not lie in"],
    ["32U NE 65833,34035", "a comma"],
    ["Hauptstraße 3", "an address"],
  ])("refuses %j (%s)", (text) => {
    expect(parseMgrs(text)).toBeNull();
  });
});
