import { describe, expect, it } from "vitest";
import {
  distanceMeters,
  formatDistance,
  isTrackStep,
  MAX_TRACK_GAP_MS,
  TRACK_COLORS,
  trackColor,
  trackLength,
} from "./track";

const at = (iso: string) => new Date(`2026-12-06T${iso}Z`);
const point = (lat: number, lng: number, time: string) => ({
  lat,
  lng,
  at: at(time),
});

describe("distanceMeters", () => {
  it("measures about 111 km for one degree of latitude", () => {
    expect(
      distanceMeters({ lat: 48, lng: 9 }, { lat: 49, lng: 9 }),
    ).toBeCloseTo(111_195, -1);
  });

  it("is zero for the same point", () => {
    expect(distanceMeters({ lat: 48, lng: 9 }, { lat: 48, lng: 9 })).toBe(0);
  });
});

describe("isTrackStep", () => {
  const last = point(48.9, 9.2, "10:00:00");

  it("takes the first point of a Spur", () => {
    expect(isTrackStep(undefined, last)).toBe(true);
  });

  it("takes a point 25 m or more away", () => {
    expect(isTrackStep(last, point(48.90023, 9.2, "10:00:10"))).toBe(true);
  });

  it("skips a point closer than 25 m within 5 minutes", () => {
    expect(isTrackStep(last, point(48.9001, 9.2, "10:04:59"))).toBe(false);
  });

  it("takes a point of a standing vehicle after 5 minutes", () => {
    expect(
      isTrackStep(last, {
        ...last,
        at: new Date(last.at.getTime() + MAX_TRACK_GAP_MS),
      }),
    ).toBe(true);
  });

  it("skips a point that is not younger", () => {
    expect(isTrackStep(last, point(49, 9.2, "09:59:00"))).toBe(false);
  });
});

describe("trackLength", () => {
  it("adds up the legs", () => {
    expect(
      trackLength([
        point(48, 9, "10:00:00"),
        point(48.001, 9, "10:01:00"),
        point(48.002, 9, "10:02:00"),
      ]),
    ).toBeCloseTo(222.4, 0);
  });

  it("is zero for one point or none", () => {
    expect(trackLength([])).toBe(0);
    expect(trackLength([point(48, 9, "10:00:00")])).toBe(0);
  });
});

describe("formatDistance", () => {
  it("shows metres below one kilometre and kilometres above", () => {
    expect(formatDistance(849.6)).toBe("850 m");
    expect(formatDistance(12_345)).toBe("12,3 km");
  });
});

describe("trackColor", () => {
  it("starts over after the last colour", () => {
    expect(trackColor(0)).toBe(TRACK_COLORS[0]);
    expect(trackColor(TRACK_COLORS.length + 1)).toBe(TRACK_COLORS[1]);
  });
});
