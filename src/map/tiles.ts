/**
 * Kartenkacheln der Lagekarte. Der Browser lädt sie von der App
 * (`src/server/tiles/tile-proxy.ts`): angemeldet unter `/kacheln`, über einen
 * Ansichtslink unter `/view/<token>/kacheln`, in der Mobilansicht unter
 * `/m/<id>/kacheln`. Die App holt sie ohne Schlüssel bei den amtlichen
 * Diensten: basemap.de und die Schummerung beim BKG, Luftbild und Beschriftung
 * beim LGL Baden-Württemberg.
 */

/** Die Kachelquellen, die der Proxy kennt. */
export const TILE_SOURCES = [
  "basemap",
  "basemap-grau",
  "relief",
  "luftbild",
  "beschriftung",
] as const;
export type TileSource = (typeof TILE_SOURCES)[number];

export function isTileSource(value: string): value is TileSource {
  return (TILE_SOURCES as readonly string[]).includes(value);
}

/** Eine Kachelebene eines Kartenstils, von unten nach oben gestapelt. */
export interface TileLayerSpec {
  source: TileSource;
  /** Ab dieser Zoomstufe lädt die Ebene Kacheln. */
  minZoom?: number;
  /** Die Schummerung wird multipliziert, damit die Karte darunter lesbar bleibt. */
  blend?: "multiply";
  opacity?: number;
  attribution: string;
}

export type MapStyleId = "karte" | "grau" | "gelaende" | "luftbild";

export interface MapStyle {
  id: MapStyleId;
  label: string;
  layers: TileLayerSpec[];
}

const year = () => new Date().getFullYear();

/** Quellenvermerk nach den Nutzungsbedingungen von basemap.de (CC BY 4.0). */
export function bkgAttribution(now = year()): string {
  return `© GeoBasis-DE / <a href="https://www.bkg.bund.de">BKG</a> (${now}) <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>`;
}

/** Quellenvermerk des LGL nach Datenlizenz Deutschland – Namensnennung 2.0. */
export function lglAttribution(now = year()): string {
  return `<a href="https://www.lgl-bw.de">LGL-BW</a> (${now}) <a href="https://www.govdata.de/dl-de/by-2-0">dl-de/by-2-0</a>`;
}

/** Die Kartenstile zur Auswahl; der erste ist voreingestellt. */
export function mapStyles(): MapStyle[] {
  const bkg = bkgAttribution();
  const lgl = lglAttribution();
  return [
    {
      id: "karte",
      label: "Karte",
      layers: [{ source: "basemap", attribution: bkg }],
    },
    {
      // Graustufen (Spezifikation 25): farbige Zeichen heben sich besser ab,
      // und nachts blendet die Karte weniger.
      id: "grau",
      label: "Karte grau",
      layers: [{ source: "basemap-grau", attribution: bkg }],
    },
    {
      id: "gelaende",
      label: "Gelände",
      layers: [
        { source: "basemap", attribution: bkg },
        { source: "relief", blend: "multiply", opacity: 0.6, attribution: bkg },
      ],
    },
    {
      id: "luftbild",
      label: "Luftbild (BW)",
      layers: [
        { source: "luftbild", attribution: lgl },
        { source: "beschriftung", minZoom: 17, attribution: lgl },
      ],
    },
  ];
}

export function isMapStyleId(value: unknown): value is MapStyleId {
  return (
    value === "karte" ||
    value === "grau" ||
    value === "gelaende" ||
    value === "luftbild"
  );
}

/**
 * Adresse der Kacheln für Leaflet; `{source}` setzt die Karte je Ebene ein.
 * Ein Ansichtslink oder die Mobilansicht übergibt ihren eigenen Pfad.
 */
export function mapTileUrl(basePath = ""): string {
  return `${basePath}/kacheln/{source}/{z}/{x}/{y}.png`;
}
