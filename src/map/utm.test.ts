import { describe, expect, it } from "vitest";
import {
  bandLatitudes,
  fitsBand,
  fromUtm,
  latitudeBand,
  parseUtm,
  toUtm,
  utmZone,
} from "./utm";
import type { LatLng } from "./view";

/** Reference values from PROJ (pyproj 3.8, WGS 84): lat, lng, zone, E, N. */
const REFERENCE: [number, number, number, number, number][] = [
  [53.55108, 9.99368, 32, 565833.07, 5934035.708],
  [0, 0, 31, 166021.443, 0],
  [0, -0.000001, 30, 833978.445, 0],
  [-0.5, 179.9999, 60, 833954.759, 9944658.617],
  [60.5, 4.5, 32, 252928.532, 6715548.234],
  [60.5, 2.9, 31, 494506.614, 6707101.34],
  [78, 8, 31, 615914.525, 8663320.201],
  [78, 9.5, 33, 372525.1, 8664359.239],
  [78, 33.5, 37, 372525.1, 8664359.239],
  [-79.9, 0, 31, 441292.553, 1128062.171],
  [83.9, 10, 33, 440754.278, 9319502.269],
  [50, 6, 32, 285015.763, 5542944.019],
  [50, 5.999999, 31, 714984.165, 5542944.016],
  [0, 180, 1, 166021.443, 0],
  [-33.8568, 151.2153, 56, 334900.57, 6252288.753],
  [40.7484, -73.9857, 18, 585628.409, 4511322.447],
  [-80, -179, 1, 461235.942, 1117747.83],
];

describe("toUtm", () => {
  it.each(REFERENCE)(
    "projects %f, %f into zone %i to the millimetre",
    (lat, lng, zone, easting, northing) => {
      const utm = toUtm({ lat, lng });
      expect(utm?.zone).toBe(zone);
      expect(utm?.easting).toBeCloseTo(easting, 3);
      expect(utm?.northing).toBeCloseTo(northing, 3);
    },
  );

  it("names the latitude band", () => {
    expect(toUtm({ lat: 53.55108, lng: 9.99368 })?.band).toBe("U");
    expect(toUtm({ lat: -33.8568, lng: 151.2153 })?.band).toBe("H");
  });

  it("has no UTM position north of 84° N or south of 80° S", () => {
    expect(toUtm({ lat: 84, lng: 0 })).toBeNull();
    expect(toUtm({ lat: -80.0001, lng: 0 })).toBeNull();
    expect(toUtm({ lat: 90, lng: 0 })).toBeNull();
  });

  it("has none for a position outside WGS 84", () => {
    expect(toUtm({ lat: 0, lng: 180.1 })).toBeNull();
    expect(toUtm({ lat: Number.NaN, lng: 0 })).toBeNull();
  });
});

describe("utmZone", () => {
  it("counts six-degree zones eastward from 180° W", () => {
    expect(utmZone(0, -180)).toBe(1);
    expect(utmZone(0, -174.0001)).toBe(1);
    expect(utmZone(0, -174)).toBe(2);
    expect(utmZone(0, -0.0001)).toBe(30);
    expect(utmZone(0, 0)).toBe(31);
    expect(utmZone(0, 179.9999)).toBe(60);
  });

  it("puts 180° E into zone 1, the same meridian as 180° W", () => {
    expect(utmZone(0, 180)).toBe(1);
  });

  it("widens zone 32 over south-western Norway", () => {
    expect(utmZone(56, 3)).toBe(32);
    expect(utmZone(56, 2.9999)).toBe(31);
    expect(utmZone(63.9999, 3)).toBe(32);
    expect(utmZone(64, 3)).toBe(31);
    expect(utmZone(55.9999, 3)).toBe(31);
    expect(utmZone(60, 11.9999)).toBe(32);
    expect(utmZone(60, 12)).toBe(33);
  });

  it("uses the zones 31, 33, 35 and 37 around Svalbard", () => {
    expect(utmZone(72, 0)).toBe(31);
    expect(utmZone(78, 8.9999)).toBe(31);
    expect(utmZone(78, 9)).toBe(33);
    expect(utmZone(78, 20.9999)).toBe(33);
    expect(utmZone(78, 21)).toBe(35);
    expect(utmZone(78, 32.9999)).toBe(35);
    expect(utmZone(78, 33)).toBe(37);
    expect(utmZone(78, 41.9999)).toBe(37);
    expect(utmZone(78, 42)).toBe(38);
    expect(utmZone(71.9999, 8)).toBe(32);
  });
});

describe("latitudeBand", () => {
  it("names the eight-degree bands C to X without I and O", () => {
    expect(latitudeBand(-80)).toBe("C");
    expect(latitudeBand(-72.0001)).toBe("C");
    expect(latitudeBand(-72)).toBe("D");
    expect(latitudeBand(-0.0001)).toBe("M");
    expect(latitudeBand(0)).toBe("N");
    expect(latitudeBand(53.55)).toBe("U");
    expect(latitudeBand(71.9999)).toBe("W");
  });

  it("stretches band X over twelve degrees up to 84° N", () => {
    expect(latitudeBand(72)).toBe("X");
    expect(latitudeBand(83.9999)).toBe("X");
  });

  it("has none outside 80° S to 84° N", () => {
    expect(latitudeBand(84)).toBeNull();
    expect(latitudeBand(-80.0001)).toBeNull();
  });
});

describe("bandLatitudes and fitsBand", () => {
  it("gives eight degrees per band and twelve for X", () => {
    expect(bandLatitudes("U")).toEqual({ south: 48, north: 56 });
    expect(bandLatitudes("X")).toEqual({ south: 72, north: 84 });
    expect(bandLatitudes("I")).toBeNull();
  });

  it("lets a latitude overhang its band by half a degree", () => {
    expect(fitsBand(56.4, "U")).toBe(true);
    expect(fitsBand(56.6, "U")).toBe(false);
    expect(fitsBand(47.6, "U")).toBe(true);
    expect(fitsBand(47.4, "U")).toBe(false);
  });
});

/** Rough ground distance in metres between two nearby points. */
function metresBetween(a: LatLng, b: LatLng): number {
  const dLng = ((((b.lng - a.lng + 540) % 360) + 360) % 360) - 180;
  const north = (b.lat - a.lat) * 111320;
  const east = dLng * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(north, east);
}

describe("fromUtm", () => {
  it.each(REFERENCE)(
    "inverts %f, %f from zone %i to the millimetre",
    (lat, lng, zone, easting, northing) => {
      const position = fromUtm(zone, lat >= 0, easting, northing);
      expect(metresBetween({ lat, lng }, position)).toBeLessThan(0.001);
    },
  );

  it.each(REFERENCE)("is the exact inverse of toUtm at %f, %f", (lat, lng) => {
    const utm = toUtm({ lat, lng })!;
    const position = fromUtm(utm.zone, lat >= 0, utm.easting, utm.northing);
    expect(metresBetween({ lat, lng }, position)).toBeLessThan(1e-6);
  });

  it("returns a longitude within ±180°", () => {
    const position = fromUtm(1, true, 166000, 0);
    expect(Math.abs(position.lng)).toBeLessThanOrEqual(180);
    expect(Math.abs(position.lng)).toBeCloseTo(179.9998, 4);
  });
});

describe("parseUtm", () => {
  const hamburg = { lat: 53.55108, lng: 9.99368 };

  it("reads zone, band, easting and northing separated by spaces", () => {
    const position = parseUtm("32U 565833 5934035");
    expect(metresBetween(hamburg, position!)).toBeLessThan(1);
  });

  it("reads them with E and N, with the zone apart from the band, in lower case", () => {
    const expected = parseUtm("32U 565833 5934035");
    expect(parseUtm("32U 565833E 5934035N")).toEqual(expected);
    expect(parseUtm("32U 565833 E 5934035 N")).toEqual(expected);
    expect(parseUtm("32 U 565833 5934035")).toEqual(expected);
    expect(parseUtm("32u 565833 5934035")).toEqual(expected);
  });

  it("reads them without spaces", () => {
    expect(parseUtm("32U5658335934035")).toEqual(
      parseUtm("32U 565833 5934035"),
    );
  });

  it("takes metres with decimals", () => {
    const position = parseUtm("32U 565833.070 5934035.708");
    expect(metresBetween(hamburg, position!)).toBeLessThan(0.001);
  });

  it("puts a band south of N into the southern hemisphere", () => {
    const position = parseUtm("56H 334901 6252289");
    expect(
      metresBetween({ lat: -33.8568, lng: 151.2153 }, position!),
    ).toBeLessThan(1);
  });

  it("reads a northing below 1000 km near the equator", () => {
    expect(parseUtm("31N 166021 100")!.lat).toBeCloseTo(0.0009, 4);
    expect(parseUtm("31N 166021 0")!.lat).toBeCloseTo(0, 8);
  });

  it.each([
    ["", "empty"],
    ["0U 565833 5934035", "zone 0"],
    ["61U 565833 5934035", "zone 61"],
    ["32I 565833 5934035", "band I"],
    ["32Z 565833 5934035", "polar band Z"],
    ["32U 56583 5934035", "a five-digit easting"],
    ["32U 565833 59340351", "an eight-digit northing"],
    ["32P 565833 5934035", "a band the point does not lie in"],
    ["32U 565833", "no northing"],
    ["32U 999999 5934035", "an easting far east of the zone"],
    ["32U 000001 5934035", "an easting far west of the zone"],
    ["32X 565833 8934035", "zone 32X, which does not exist"],
    ["32U NE 65833 34035", "MGRS"],
  ])("refuses %j (%s)", (text) => {
    expect(parseUtm(text)).toBeNull();
  });
});
