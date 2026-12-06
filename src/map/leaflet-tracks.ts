import L from "leaflet";
import type { TrackSpec } from "./adapter";

/**
 * Die Fahrzeugspuren auf der Karte: je Spur eine Linie in ihrer Farbe. Sie
 * nehmen keine Klicks an, damit Platzieren und Standortanzeige durch sie
 * hindurch gehen. `set` ersetzt alle Spuren auf einmal.
 */
export function createTrackLayers(map: L.Map) {
  const group = L.layerGroup().addTo(map);
  return {
    set(tracks: TrackSpec[]) {
      group.clearLayers();
      for (const track of tracks) {
        if (track.points.length < 2) continue;
        L.polyline(
          track.points.map((p): L.LatLngTuple => [p.lat, p.lng]),
          {
            color: track.color,
            weight: 3,
            opacity: 0.8,
            interactive: false,
          },
        ).addTo(group);
      }
    },
  };
}
