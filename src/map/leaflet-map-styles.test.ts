import { afterEach, beforeEach, expect, it } from "vitest";
import { mountPlainLeafletMap } from "./leaflet-map.fixtures";
import {
  addMapStyles,
  MAP_DIMMED_STORAGE_KEY,
  MAP_STYLE_STORAGE_KEY,
} from "./leaflet-map-styles";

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

it("offers Karte, Karte grau, Gelände and Luftbild to choose from", () => {
  const { map, container } = mountPlainLeafletMap();

  addMapStyles(map, TILE_URL);

  const labels = [
    ...container.querySelectorAll(".leaflet-control-layers-base label"),
  ].map((node) => node.textContent?.trim());
  expect(labels).toEqual(["Karte", "Karte grau", "Gelände", "Luftbild (BW)"]);
});

it("lays the relief over the map for Gelände", () => {
  const { map, container } = mountPlainLeafletMap();
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Gelände").click();

  expect(tileSources(container)).toEqual(new Set(["basemap", "relief"]));
  const relief = container.querySelector(".kachel-multiply");
  expect(relief).not.toBeNull();
});

it("shows basemap.de in shades of grey for Karte grau and remembers it", () => {
  const { map, container } = mountPlainLeafletMap();
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Karte grau").click();

  expect(tileSources(container)).toEqual(new Set(["basemap-grau"]));
  expect(localStorage.getItem(MAP_STYLE_STORAGE_KEY)).toBe("grau");
  const credit = container.querySelector(".leaflet-control-attribution");
  expect(credit?.textContent).toMatch(/BKG/);
});

const dimCheckbox = (container: HTMLElement) => {
  const entry = [
    ...container.querySelectorAll(".leaflet-control-layers-overlays label"),
  ].find((node) => node.textContent?.trim() === "Karte gedimmt");
  const box = entry?.querySelector("input");
  if (!box) throw new Error("Kein Schalter „Karte gedimmt“");
  return box;
};

it("dims the tiles, not the symbols, with Karte gedimmt and remembers it", () => {
  const first = mountPlainLeafletMap();
  addMapStyles(first.map, TILE_URL);
  expect(first.container).not.toHaveClass("karte-gedimmt");

  dimCheckbox(first.container).click();

  expect(first.container).toHaveClass("karte-gedimmt");
  expect(localStorage.getItem(MAP_DIMMED_STORAGE_KEY)).toBe("1");

  const second = mountPlainLeafletMap();
  addMapStyles(second.map, TILE_URL);
  expect(second.container).toHaveClass("karte-gedimmt");
  expect(dimCheckbox(second.container).checked).toBe(true);

  dimCheckbox(second.container).click();
  expect(second.container).not.toHaveClass("karte-gedimmt");
  expect(localStorage.getItem(MAP_DIMMED_STORAGE_KEY)).toBeNull();
});

it("shows aerial images with street names for Luftbild and credits the LGL", () => {
  const { map, container } = mountPlainLeafletMap();
  map.setZoom(17, { animate: false });
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Luftbild (BW)").click();

  expect(tileSources(container)).toEqual(new Set(["luftbild", "beschriftung"]));
  const credit = container.querySelector(".leaflet-control-attribution");
  expect(credit?.textContent).toMatch(/LGL-BW \(\d{4}\) dl-de\/by-2-0/);
  expect(credit?.textContent).not.toMatch(/BKG/);
});

it("leaves out the street names where they would be too small to read", () => {
  const { map, container } = mountPlainLeafletMap();
  map.setZoom(16, { animate: false });
  addMapStyles(map, TILE_URL);

  styleRadio(container, "Luftbild (BW)").click();

  expect(tileSources(container)).toEqual(new Set(["luftbild"]));
  expect(map.getZoom()).toBe(16);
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
