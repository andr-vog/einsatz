import { describe, expect, it, vi } from "vitest";
import type { What3WordsResult } from "@/map/location-services";
import { type LocateDeps, locateSite } from "./locate-site";

const SQUARE = {
  words: "gefüllt.kleiner.nachmittag",
  nearestPlace: "Hamburg",
  lat: 53.55108,
  lng: 9.993684,
};
const ADDRESS_HIT = {
  label: "Hauptstraße 23, Hamburg",
  lat: 53.55,
  lng: 10.01,
};

function deps(over: Partial<NonNullable<LocateDeps["what3words"]>> = {}) {
  const what3words = {
    positionOf: vi.fn(async (): Promise<What3WordsResult> => SQUARE),
    nearestAddress: vi.fn(async () => ({
      label: "Mönckebergstraße 7, 20095 Hamburg",
      lat: 53.5511,
      lng: 9.9937,
    })),
    ...over,
  };
  const searchAddress = vi.fn(async () => ({ hit: ADDRESS_HIT }));
  return { what3words, searchAddress } satisfies LocateDeps;
}

describe("locateSite", () => {
  it("searches an address as before", async () => {
    const given = deps();
    expect(await locateSite("Hauptstraße 23", given)).toEqual({
      hit: ADDRESS_HIT,
    });
    expect(given.what3words.positionOf).not.toHaveBeenCalled();
  });

  it("resolves a What3Words address exactly and notes street and words in the Ort", async () => {
    const given = deps();

    const result = await locateSite("///gefüllt.kleiner.nachmittag", given);

    expect(result).toEqual({
      hit: {
        label: "///gefüllt.kleiner.nachmittag",
        lat: 53.55108,
        lng: 9.993684,
      },
      what3words: true,
      address:
        "Mönckebergstraße 7, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
    });
    expect(given.what3words.positionOf).toHaveBeenCalledWith(
      "///gefüllt.kleiner.nachmittag",
    );
    expect(given.what3words.nearestAddress).toHaveBeenCalledWith({
      lat: 53.55108,
      lng: 9.993684,
    });
    expect(given.searchAddress).not.toHaveBeenCalled();
  });

  it("notes the nearest place of What3Words when there is no street nearby", async () => {
    const given = deps({
      nearestAddress: vi.fn(async () => ({
        error: "Keine Adresse im Umkreis von 100 m.",
      })),
    });
    const result = await locateSite("///gefüllt.kleiner.nachmittag", given);
    expect(result).toMatchObject({
      address: "nahe Hamburg (///gefüllt.kleiner.nachmittag)",
    });
  });

  it("notes only the words without street and nearest place", async () => {
    const given = deps({
      positionOf: vi.fn(async () => ({ ...SQUARE, nearestPlace: "" })),
      nearestAddress: vi.fn(async () => ({ error: "x" })),
    });
    const result = await locateSite("///gefüllt.kleiner.nachmittag", given);
    expect(result).toMatchObject({
      address: "(///gefüllt.kleiner.nachmittag)",
    });
  });

  it("says that What3Words is not set up, asking nothing", async () => {
    const given = deps();
    expect(
      await locateSite("///gefüllt.kleiner.nachmittag", {
        ...given,
        what3words: null,
      }),
    ).toEqual({ error: "What3Words ist nicht eingerichtet." });
    expect(given.searchAddress).not.toHaveBeenCalled();
  });

  it("passes on what What3Words answers instead of a square", async () => {
    const given = deps({
      positionOf: vi.fn(async () => ({
        error: "What3Words lehnt die Anfrage ab (Kontingent oder Tarif).",
      })),
    });
    expect(await locateSite("///gefüllt.kleiner.nachmittag", given)).toEqual({
      error: "What3Words lehnt die Anfrage ab (Kontingent oder Tarif).",
    });
    expect(given.what3words.nearestAddress).not.toHaveBeenCalled();
  });

  it("says so when a request to the server itself fails", async () => {
    const given = deps({
      positionOf: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    });
    expect(await locateSite("///gefüllt.kleiner.nachmittag", given)).toEqual({
      error: "Keine Verbindung zum Server, bitte noch einmal.",
    });
  });

  describe("three words without ///", () => {
    it("asks What3Words first", async () => {
      const given = deps();
      const result = await locateSite("gefüllt.kleiner.nachmittag", given);
      expect(result).toMatchObject({ what3words: true });
      expect(given.searchAddress).not.toHaveBeenCalled();
    });

    it("searches them as an address when What3Words does not know them", async () => {
      const given = deps({
        positionOf: vi.fn(async () => ({
          error: "Diese drei Wörter kennt What3Words nicht.",
        })),
      });
      expect(await locateSite("Joh.Seb.Bach", given)).toEqual({
        hit: ADDRESS_HIT,
      });
      expect(given.searchAddress).toHaveBeenCalledWith("Joh.Seb.Bach");
    });

    it("passes on other What3Words errors instead of searching", async () => {
      const given = deps({
        positionOf: vi.fn(async () => ({
          error: "What3Words lehnt die Anfrage ab (Kontingent oder Tarif).",
        })),
      });
      expect(await locateSite("gefüllt.kleiner.nachmittag", given)).toEqual({
        error: "What3Words lehnt die Anfrage ab (Kontingent oder Tarif).",
      });
      expect(given.searchAddress).not.toHaveBeenCalled();
    });

    it("searches them as an address when What3Words is not set up", async () => {
      const given = deps();
      expect(
        await locateSite("Joh.Seb.Bach", { ...given, what3words: null }),
      ).toEqual({ hit: ADDRESS_HIT });
    });
  });
});
