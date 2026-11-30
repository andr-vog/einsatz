import { describe, expect, it } from "vitest";
import {
  mapPhotonAddress,
  mapPhotonFeatures,
  photonReverseUrl,
  photonSearchUrl,
} from "./photon";

describe("mapPhotonFeatures", () => {
  it("maps GeoJSON features to labelled hits with lat/lng", () => {
    const hits = mapPhotonFeatures({
      features: [
        {
          geometry: { type: "Point", coordinates: [9.99, 53.55] },
          properties: {
            name: "Rathaus",
            city: "Hamburg",
            country: "Deutschland",
          },
        },
      ],
    });
    expect(hits).toEqual([
      { label: "Rathaus, Hamburg, Deutschland", lat: 53.55, lng: 9.99 },
    ]);
  });

  it("skips features without point coordinates and tolerates empty input", () => {
    expect(
      mapPhotonFeatures({ features: [{ properties: { name: "x" } }] }),
    ).toEqual([]);
    expect(mapPhotonFeatures({})).toEqual([]);
  });

  it("skips a feature whose second coordinate is not a number", () => {
    expect(
      mapPhotonFeatures({
        features: [
          {
            geometry: { type: "Point", coordinates: [9.99, "nope"] as never },
            properties: { name: "x" },
          },
        ],
      }),
    ).toEqual([]);
  });

  it("rejects non-Point geometries (e.g. a 2-vertex line)", () => {
    expect(
      mapPhotonFeatures({
        features: [
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [9, 53],
                [10, 54],
              ],
            } as never,
            properties: { name: "x" },
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("photonSearchUrl", () => {
  it("asks for five German hits", () => {
    expect(photonSearchUrl("Hauptstraße 23")).toBe(
      "https://photon.komoot.io/api?q=Hauptstra%C3%9Fe%2023&limit=5&lang=de",
    );
  });

  it("prefers hits near a given point", () => {
    expect(photonSearchUrl("Hauptstraße 23", { lat: 53.55, lng: 9.99 })).toBe(
      "https://photon.komoot.io/api?q=Hauptstra%C3%9Fe%2023&limit=5&lang=de&lat=53.55&lon=9.99",
    );
  });
});

describe("photonReverseUrl", () => {
  it("asks for the one nearest house or street within 100 m, in German", () => {
    expect(photonReverseUrl({ lat: 53.55108, lng: 9.99368 })).toBe(
      "https://photon.komoot.io/reverse?lat=53.55108&lon=9.99368&lang=de&limit=1&radius=0.1&layer=house&layer=street",
    );
  });
});

describe("mapPhotonAddress", () => {
  const feature = (properties: Record<string, string>) => ({
    features: [
      {
        geometry: {
          type: "Point",
          coordinates: [9.2167754, 48.9450402] as [number, number],
        },
        properties,
      },
    ],
  });

  it("names a house by street, house number, postcode and city, not by its name", () => {
    expect(
      mapPhotonAddress(
        feature({
          type: "house",
          name: "LAUTMACHER Veranstaltungstechnik",
          street: "Steinheimer Straße",
          housenumber: "3",
          postcode: "71691",
          city: "Freiberg am Neckar",
        }),
      ),
    ).toEqual({
      label: "Steinheimer Straße 3, 71691 Freiberg am Neckar",
      lat: 48.9450402,
      lng: 9.2167754,
    });
  });

  it("names a street by its name", () => {
    expect(
      mapPhotonAddress(
        feature({
          type: "street",
          name: "Plan",
          postcode: "20095",
          city: "Hamburg",
        }),
      )?.label,
    ).toBe("Plan, 20095 Hamburg");
  });

  it("falls back to the name of a house without a street", () => {
    expect(
      mapPhotonAddress(
        feature({ type: "house", name: "Hütte", city: "Ilsfeld" }),
      )?.label,
    ).toBe("Hütte, Ilsfeld");
  });

  it("takes label and point from the same feature", () => {
    const hit = mapPhotonAddress({
      features: [
        { properties: { type: "street", name: "Ohne Punkt" } },
        {
          geometry: {
            type: "Point",
            coordinates: [9.99, 53.55] as [number, number],
          },
          properties: { type: "street", name: "Plan", city: "Hamburg" },
        },
      ],
    });
    expect(hit).toEqual({ label: "Plan, Hamburg", lat: 53.55, lng: 9.99 });
  });

  it("has none without a feature", () => {
    expect(mapPhotonAddress({ features: [] })).toBeNull();
    expect(mapPhotonAddress({})).toBeNull();
  });
});
