import { describe, expect, it } from "vitest";
import { fromUtm, latitudeBand, toUtm, utmZone } from "./utm";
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
