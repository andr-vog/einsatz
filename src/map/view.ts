/** Ein Punkt auf der Karte (WGS84). */
export interface LatLng {
  lat: number;
  lng: number;
}

/** Ein Kartenausschnitt: Mittelpunkt und Zoomstufe. */
export interface MapView extends LatLng {
  zoom: number;
}

/** Ein Kartenausschnitt als Fläche: Mittelpunkt sowie Breite und Höhe am Boden in Metern. */
export interface ViewExtent extends LatLng {
  widthM: number;
  heightM: number;
}

/**
 * Maximale Zoomstufe des Tile-Layers. Eine gemeinsame Konstante, damit der
 * Leaflet-Tile-Layer (`leaflet-adapter.ts`) und die serverseitige Validierung
 * der Standardansicht (`assertMapView`) nicht auseinanderlaufen.
 */
export const MAX_TILE_ZOOM = 19;

/** Fallback, wenn weder ein lokaler noch ein Rahmeneinsatz-Standardausschnitt existiert: Mitte Deutschlands. */
export const FALLBACK_VIEW: MapView = { lat: 51.1633, lng: 10.4477, zoom: 6 };

/**
 * Wählt den Startausschnitt beim Öffnen der Lagekarte: der lokal je Browser
 * zuletzt genutzte Ausschnitt hat Vorrang, sonst der Standardausschnitt des
 * Rahmeneinsatzes, sonst der Fallback.
 */
export function chooseInitialView(
  localLastView: MapView | null,
  frameOperationDefaultView: MapView | null,
): MapView {
  return localLastView ?? frameOperationDefaultView ?? FALLBACK_VIEW;
}
