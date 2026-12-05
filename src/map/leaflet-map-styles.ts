import L from "leaflet";
import "./leaflet-map-styles.css";
import { isMapStyleId, type MapStyleId, mapStyles } from "./tiles";
import { MAX_TILE_ZOOM } from "./view";

/** Unter diesem Schlüssel merkt sich der Browser den gewählten Kartenstil. */
export const MAP_STYLE_STORAGE_KEY = "einsatz:kartenstil";

function readStyle(): MapStyleId | null {
  try {
    const stored = localStorage.getItem(MAP_STYLE_STORAGE_KEY);
    return isMapStyleId(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeStyle(id: MapStyleId): void {
  try {
    localStorage.setItem(MAP_STYLE_STORAGE_KEY, id);
  } catch {
    // Speicher nicht verfügbar (z. B. privater Modus) – Wahl gilt nur hier.
  }
}

/**
 * Legt die Kartenstile (Karte, Gelände, Luftbild) als Grundkarten an, mit
 * Auswahl oben rechts (unten rechts liegen Zoom und Kartenknöpfe). Gezeigt wird der zuletzt in diesem
 * Browser gewählte Stil, sonst die Karte.
 *
 * Die App sendet keinen Referer (Referrer-Policy: no-referrer); Kacheln
 * nennen nur den Origin, nie den Pfad – der kann ein Geräte- oder
 * Ansichtslink sein.
 */
export function addMapStyles(map: L.Map, tileUrl: string): void {
  const styles = mapStyles();
  const groups = new Map<MapStyleId, L.LayerGroup>();
  const control = L.control.layers(undefined, undefined, {
    position: "topright",
    collapsed: true,
  });
  for (const style of styles) {
    const group = L.layerGroup(
      style.layers.map((layer) =>
        L.tileLayer(tileUrl, {
          source: layer.source,
          attribution: layer.attribution,
          minZoom: layer.minZoom ?? 0,
          maxZoom: MAX_TILE_ZOOM,
          opacity: layer.opacity ?? 1,
          className: layer.blend ? `kachel-${layer.blend}` : "",
          referrerPolicy: "strict-origin",
        } as L.TileLayerOptions),
      ),
    );
    groups.set(style.id, group);
    control.addBaseLayer(group, style.label);
  }
  const initial =
    groups.get(readStyle() ?? styles[0].id) ?? groups.values().next().value;
  initial?.addTo(map);
  control.addTo(map);
  map.on("baselayerchange", (event: L.LayersControlEvent) => {
    for (const [id, group] of groups) {
      if (group === event.layer) writeStyle(id);
    }
  });
}
