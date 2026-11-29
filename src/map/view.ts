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

/**
 * Fallback, wenn weder ein lokaler noch ein Standardausschnitt des
 * Rahmeneinsatzes oder der Organisation existiert: der Raum Steinheim an der
 * Murr/Großbottwar.
 */
export const FALLBACK_VIEW: MapView = { lat: 48.984, lng: 9.288, zoom: 12 };

/**
 * Wählt den Startausschnitt beim Öffnen der Lagekarte: der lokal je Browser
 * zuletzt genutzte Ausschnitt hat Vorrang, sonst der Standardausschnitt des
 * Rahmeneinsatzes, sonst der Standardausschnitt der Organisation, sonst der
 * Fallback.
 */
export function chooseInitialView(
  localLastView: MapView | null,
  frameOperationDefaultView: MapView | null,
  organizationDefaultView: MapView | null,
): MapView {
  return (
    localLastView ??
    frameOperationDefaultView ??
    organizationDefaultView ??
    FALLBACK_VIEW
  );
}
