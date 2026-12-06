import { describe, expect, it } from "vitest";
import { symbolChoiceLabel } from "./symbol-choice";

describe("symbolChoiceLabel", () => {
  it("names a Kartenzeichen by its Bezeichnung", () => {
    expect(
      symbolChoiceLabel({
        composition: {
          grundzeichen: "taktische-formation",
          text: " Zugtrupp ",
        },
        lat: 48.9,
        lng: 9.19,
      }),
    ).toBe("Zugtrupp");
  });

  it("tells unlabelled ones apart by their kind of sign and rough position", () => {
    expect(
      symbolChoiceLabel({
        composition: { grundzeichen: "taktische-formation" },
        lat: 48.897512,
        lng: 9.191634,
      }),
    ).toBe("Ohne Bezeichnung · Taktische Formation · 48.8975, 9.1916");
    expect(
      symbolChoiceLabel({
        composition: {
          grundzeichen: "kraftfahrzeug-landgebunden",
          kurzbezeichnung: "RTW",
        },
        lat: 48.9,
        lng: 9.19,
      }),
    ).toBe("Ohne Bezeichnung · RTW · 48.9000, 9.1900");
    expect(symbolChoiceLabel({ composition: {}, lat: 48.9, lng: 9.19 })).toBe(
      "Ohne Bezeichnung · ohne taktisches Zeichen · 48.9000, 9.1900",
    );
  });
});
