import { describe, expect, it } from "vitest";
import {
  formatDecimalDegrees,
  formatDegreesMinutes,
  isMarkedWhat3Words,
  looksLikeWhat3Words,
  MAX_COORDINATE_INPUT_LENGTH,
  parseCoordinates,
} from "./coordinates";

const HAMBURG = { lat: 53.55108, lng: 9.99368 };

/** Within about a centimetre. */
function expectAt(
  text: string,
  expected: { lat: number; lng: number },
  digits = 7,
) {
  const position = parseCoordinates(text);
  expect(position, text).not.toBeNull();
  expect(position!.lat, text).toBeCloseTo(expected.lat, digits);
  expect(position!.lng, text).toBeCloseTo(expected.lng, digits);
}

describe("parseCoordinates: Dezimalgrad", () => {
  it.each([
    "53.55108, 9.99368",
    "53.55108,9.99368",
    "53.55108 9.99368",
    "53.55108; 9.99368",
    "53.55108 / 9.99368",
    "  53.55108,   9.99368  ",
  ])("reads %j with a decimal point", (text) => {
    expectAt(text, HAMBURG);
  });

  it.each([
    "53,55108, 9,99368",
    "53,55108 9,99368",
    "53,55108; 9,99368",
    "53,55108,9,99368",
  ])("reads %j with a decimal comma", (text) => {
    expectAt(text, HAMBURG);
  });

  it.each([
    "53.55108 N, 9.99368 E",
    "53.55108N 9.99368E",
    "N 53.55108 E 9.99368",
    "N53.55108 E9.99368",
    "53.55108° N, 9.99368° O",
    "53,55108° N 9,99368° O",
    "9.99368 E, 53.55108 N",
    "n 53.55108 o 9.99368",
  ])("reads %j with Himmelsrichtungen", (text) => {
    expectAt(text, HAMBURG);
  });

  it("reads south and west as negative, also from a sign", () => {
    expectAt("33.8568 S, 151.2153 E", { lat: -33.8568, lng: 151.2153 });
    expectAt("-33.8568, 151.2153", { lat: -33.8568, lng: 151.2153 });
    expectAt("40.7484 N 73.9857 W", { lat: 40.7484, lng: -73.9857 });
    expectAt("40.7484, −73.9857", { lat: 40.7484, lng: -73.9857 });
    expectAt("+40.7484, -73.9857", { lat: 40.7484, lng: -73.9857 });
  });

  it("reads whole degrees only with a sign of degrees or a Himmelsrichtung", () => {
    expectAt("53° 10°", { lat: 53, lng: 10 });
    expectAt("53 N 10 E", { lat: 53, lng: 10 });
  });

  it("reads the equator, the prime meridian and the 180th meridian", () => {
    expectAt("0.0, 0.0", { lat: 0, lng: 0 });
    expectAt("0.0 0.0", { lat: 0, lng: 0 });
    expectAt("0.0, 180.0", { lat: 0, lng: 180 });
    expectAt("0.0, -180.0", { lat: 0, lng: -180 });
    expectAt("-0.00001, -0.00001", { lat: -0.00001, lng: -0.00001 });
    expectAt("90 N, 180 W", { lat: 90, lng: -180 });
  });
});

describe("parseCoordinates: Grad und Minuten", () => {
  const dm = { lat: 53 + 33.065 / 60, lng: 9 + 59.621 / 60 };

  it.each([
    "53° 33,065′ N, 9° 59,621′ O",
    "53° 33.065' N, 9° 59.621' E",
    "53°33.065'N 9°59.621'E",
    "N 53° 33.065′ E 9° 59.621′",
    "N53 33.065 E009 59.621",
    "53 33.065 N 9 59.621 E",
    "53 33.065, 9 59.621",
    "53 33.065 9 59.621",
    "53° 33.065’ N, 9° 59.621’ O",
  ])("reads %j", (text) => {
    expectAt(text, dm);
  });

  it("reads south and west", () => {
    expectAt("33° 51,408′ S, 151° 12,918′ O", {
      lat: -(33 + 51.408 / 60),
      lng: 151 + 12.918 / 60,
    });
    expectAt("S 33 51.408 W 151 12.918", {
      lat: -(33 + 51.408 / 60),
      lng: -(151 + 12.918 / 60),
    });
  });
});

describe("parseCoordinates: Grad, Minuten und Sekunden", () => {
  const dms = {
    lat: 53 + 33 / 60 + 3.9 / 3600,
    lng: 9 + 59 / 60 + 37.25 / 3600,
  };

  it.each([
    "53° 33′ 3,9″ N, 9° 59′ 37,25″ O",
    `53°33'03.9"N 9°59'37.25"E`,
    "53°33'03.9''N 9°59'37.25''E",
    "53° 33’ 03.9” N 9° 59’ 37.25” E",
    "N 53 33 3.9 E 9 59 37.25",
    "53 33 3.9, 9 59 37.25",
  ])("reads %j", (text) => {
    expectAt(text, dms);
  });
});

describe("parseCoordinates: UTM und MGRS", () => {
  it.each([
    "32U NE 65833 34035",
    "32UNE6583334035",
    "32une 65833 34035",
    "32U 565833 5934035",
    "32U5658335934035",
  ])("reads %j", (text) => {
    // Cut to the metre: within about a metre of the point.
    expectAt(text, HAMBURG, 4);
  });
});

describe("parseCoordinates: refuses", () => {
  it.each([
    ["", "nothing"],
    ["Mönckebergstraße 7", "an address"],
    ["Hauptstraße 5, 3", "an address with numbers"],
    ["A7 km 23", "a road and kilometre"],
    ["Weg 5 Nord", "words that start with a direction"],
    ["53,5", "one number"],
    ["53 10", "two whole numbers without anything else"],
    ["53, 10", "two whole numbers with a comma"],
    ["12/3", "a house number"],
    ["1;2", "two whole numbers with a semicolon"],
    ["53.5, 10", "a whole number beside a decimal one"],
    ["112", "a single number"],
    ["53.5, 9.9, 3.1", "three numbers"],
    ["53.5; 9.9; 3.1", "two separators"],
    ["91.0, 0.0", "a latitude beyond 90°"],
    ["0.0, 180.5", "a longitude beyond 180°"],
    ["53 N 9 N", "two latitudes"],
    ["53 E 9 O", "two longitudes"],
    ["-53 S, 9 E", "a sign and a Himmelsrichtung"],
    ["N 53 S, 9 E", "two Himmelsrichtungen for one value"],
    ["53° 60′ N, 9° 0′ O", "60 minutes"],
    ["53° 33′ 60″ N, 9° 0′ 0″ O", "60 seconds"],
    ["53.5° 33′ N, 9° 0′ O", "minutes after fractional degrees"],
    ["53° 33′ N° 9", "a unit in the wrong place"],
    ["53″ N, 9″ O", "seconds without degrees"],
    ["///gefüllt.kleiner.nachmittag", "What3Words"],
    ["32U NE 65833", "half an MGRS reference"],
  ])("%j (%s)", (text) => {
    expect(parseCoordinates(text)).toBeNull();
  });

  it(`refuses input longer than ${MAX_COORDINATE_INPUT_LENGTH} characters`, () => {
    const long = `53.${"5".repeat(MAX_COORDINATE_INPUT_LENGTH)}, 9.99368`;
    expect(parseCoordinates(long)).toBeNull();
    const padded = `53.55108,${" ".repeat(MAX_COORDINATE_INPUT_LENGTH)}9.99368`;
    expect(parseCoordinates(padded)).toBeNull();
  });
});

describe("formatDecimalDegrees", () => {
  it("writes latitude and longitude with five decimals and a point", () => {
    expect(formatDecimalDegrees(HAMBURG)).toBe("53.55108, 9.99368");
    expect(formatDecimalDegrees({ lat: -33.8568, lng: 151.2153 })).toBe(
      "-33.85680, 151.21530",
    );
  });

  it("rounds to five decimals, about a metre", () => {
    expect(formatDecimalDegrees({ lat: 53.551084, lng: 9.993676 })).toBe(
      "53.55108, 9.99368",
    );
  });

  it("writes no minus before a zero", () => {
    expect(formatDecimalDegrees({ lat: -0.000001, lng: -0.000004 })).toBe(
      "0.00000, 0.00000",
    );
  });

  it("is read back to the same point", () => {
    const text = formatDecimalDegrees({ lat: -12.34567, lng: -179.99999 });
    expectAt(text, { lat: -12.34567, lng: -179.99999 });
  });
});

describe("formatDegreesMinutes", () => {
  it("writes degrees and decimal minutes with a comma and N/S, O/W", () => {
    expect(formatDegreesMinutes(HAMBURG)).toBe("53° 33,065′ N, 9° 59,621′ O");
    expect(formatDegreesMinutes({ lat: -33.8568, lng: -151.2153 })).toBe(
      "33° 51,408′ S, 151° 12,918′ W",
    );
  });

  it("writes minutes with two digits before the comma", () => {
    expect(formatDegreesMinutes({ lat: 53.05, lng: 9.0001 })).toBe(
      "53° 03,000′ N, 9° 00,006′ O",
    );
  });

  it("carries rounded-up minutes into the degree", () => {
    expect(formatDegreesMinutes({ lat: 53.9999999, lng: -9.9999999 })).toBe(
      "54° 00,000′ N, 10° 00,000′ W",
    );
  });

  it("writes the equator and prime meridian as N and O", () => {
    expect(formatDegreesMinutes({ lat: 0, lng: 0 })).toBe(
      "0° 00,000′ N, 0° 00,000′ O",
    );
    expect(formatDegreesMinutes({ lat: -0.0000001, lng: -0.0000001 })).toBe(
      "0° 00,000′ N, 0° 00,000′ O",
    );
  });

  it("writes the 180th meridian", () => {
    expect(formatDegreesMinutes({ lat: 0, lng: 180 })).toBe(
      "0° 00,000′ N, 180° 00,000′ O",
    );
    expect(formatDegreesMinutes({ lat: 0, lng: -180 })).toBe(
      "0° 00,000′ N, 180° 00,000′ W",
    );
  });

  it("is read back to within two metres", () => {
    const position = parseCoordinates(formatDegreesMinutes(HAMBURG))!;
    expect(position.lat).toBeCloseTo(HAMBURG.lat, 4);
    expect(position.lng).toBeCloseTo(HAMBURG.lng, 4);
  });
});

describe("isMarkedWhat3Words", () => {
  it("takes three words only with /// for What3Words for sure", () => {
    expect(isMarkedWhat3Words("///gefüllt.kleiner.nachmittag")).toBe(true);
    expect(isMarkedWhat3Words(" ///Filled.Count.Soap ")).toBe(true);
    expect(isMarkedWhat3Words("gefüllt.kleiner.nachmittag")).toBe(false);
    expect(isMarkedWhat3Words("Joh.Seb.Bach")).toBe(false);
    expect(isMarkedWhat3Words("///filled.count")).toBe(false);
  });
});

describe("looksLikeWhat3Words", () => {
  it.each([
    "///gefüllt.kleiner.nachmittag",
    "gefüllt.kleiner.nachmittag",
    "  ///filled.count.soap ",
    "Filled.Count.Soap",
  ])("recognises %j", (text) => {
    expect(looksLikeWhat3Words(text)).toBe(true);
  });

  it.each([
    "filled.count",
    "filled.count.soap.extra",
    "///filled count soap",
    "53.55.10",
    "filled.count.53",
    "Mönckebergstraße 7",
    "",
    `///${"a".repeat(MAX_COORDINATE_INPUT_LENGTH)}.b.c`,
  ])("does not take %j for What3Words", (text) => {
    expect(looksLikeWhat3Words(text)).toBe(false);
  });
});
