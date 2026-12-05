import { afterEach, beforeEach, expect, it } from "vitest";
import { mountPlainLeafletMap } from "./leaflet-map.fixtures";
import { addMapStyles, MAP_STYLE_STORAGE_KEY } from "./leaflet-map-styles";

const TILE_URL = "/kacheln/{source}/{z}/{x}/{y}.png";

const tileSources = (container: HTMLElement) =>
  new Set(
    [...container.querySelectorAll<HTMLImageElement>("img.leaflet-tile")].map(
      (tile) => new URL(tile.src).pathname.split("/")[2],
    ),
  );

const styleRadio = (container: HTMLElement, label: string) => {
  const entry = [
    ...container.querySelectorAll(".leaflet-control-layers-base label"),
  ].find((node) => node.textContent?.trim() === label);
  const radio = entry?.querySelector("input");
  if (!radio) throw new Error(`Kein Kartenstil „${label}“`);
  return radio;
};

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

it("shows basemap.de by default and credits BKG under CC BY 4.0", () => {
  const { map, container } = mountPlainLeafletMap();

  addMapStyles(map, TILE_URL);

  expect(tileSources(container)).toEqual(new Set(["basemap"]));
  const credit = container.querySelector(".leaflet-control-attribution");
  expect(credit?.textContent).toMatch(
    /GeoBasis-DE \/ BKG \(\d{4}\) CC BY 4\.0/,
  );
});

it("offers Karte, Gelände and Luftbild to choose from", () => {
  const { map, container } = mountPlainLeafletMap();

  addMapStyles(map, TILE_URL);

  const labels = [
    ...container.querySelectorAll(".leaflet-control-layers-base label"),
  ].map((node) => node.textContent?.trim());
  expect(labels).toEqual(["Karte", "Gelände", "Luftbild (BW)"]);
});

it("lays the relief over the map for Gelände", () => {
  const { map, container } = mountPlainLeafletMap();
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Gelände").click();

  expect(tileSources(container)).toEqual(new Set(["basemap", "relief"]));
  const relief = container.querySelector(".kachel-multiply");
  expect(relief).not.toBeNull();
});

it("shows aerial images with street names for Luftbild and credits the LGL", () => {
  const { map, container } = mountPlainLeafletMap();
  map.setZoom(15, { animate: false });
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Luftbild (BW)").click();

  expect(tileSources(container)).toEqual(new Set(["luftbild", "beschriftung"]));
  const credit = container.querySelector(".leaflet-control-attribution");
  expect(credit?.textContent).toMatch(/LGL-BW \(\d{4}\) dl-de\/by-2-0/);
  expect(credit?.textContent).not.toMatch(/BKG/);
});

it("leaves out the street names where they would be too small to read", () => {
  const { map, container } = mountPlainLeafletMap();
  map.setZoom(10, { animate: false });
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Luftbild (BW)").click();

  expect(tileSources(container)).toEqual(new Set(["luftbild"]));
  expect(map.getZoom()).toBe(10);
  expect(map.getMinZoom()).toBe(0);
});

it("remembers the chosen style in this browser for the next map", () => {
  const first = mountPlainLeafletMap();
  addMapStyles(first.map, TILE_URL);
  styleRadio(first.container, "Gelände").click();
  expect(localStorage.getItem(MAP_STYLE_STORAGE_KEY)).toBe("gelaende");

  const second = mountPlainLeafletMap();
  addMapStyles(second.map, TILE_URL);

  expect(tileSources(second.container)).toEqual(new Set(["basemap", "relief"]));
});

it("falls back to the map when the remembered style is unknown", () => {
  localStorage.setItem(MAP_STYLE_STORAGE_KEY, "satellit");
  const { map, container } = mountPlainLeafletMap();

  addMapStyles(map, TILE_URL);

  expect(tileSources(container)).toEqual(new Set(["basemap"]));
});

it("sends tile requests with the app's origin only", () => {
  const { map, container } = mountPlainLeafletMap();

  addMapStyles(map, TILE_URL);

  const tiles = [
    ...container.querySelectorAll<HTMLImageElement>("img.leaflet-tile"),
  ];
  expect(tiles).not.toHaveLength(0);
  for (const tile of tiles) expect(tile.referrerPolicy).toBe("strict-origin");
});
