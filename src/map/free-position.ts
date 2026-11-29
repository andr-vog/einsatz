import type { LatLng, MapView } from "./view";

/** Meter je Bildschirmpixel bei Web-Mercator auf dieser Breite und Zoomstufe. */
export function metersPerPixel(lat: number, zoom: number): number {
  return (156_543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

/** So nah (px) darf ein anderes Kartenzeichen nicht liegen: Zeichen samt Kasten. */
const CLEARANCE = { x: 80, y: 60 };

/**
 * Plätze um die Mitte in Bildschirmpixeln, in dieser Reihenfolge: die Mitte,
 * dann Ring um Ring darunter, rechts, links, darüber und schräg. Unten zuerst,
 * weil der Kasten unter dem Zeichen steht.
 */
function* candidates(): Generator<{ x: number; y: number }> {
  yield { x: 0, y: 0 };
  for (let ring = 1; ring <= 6; ring++) {
    const dx = ring * CLEARANCE.x;
    const dy = ring * CLEARANCE.y;
    for (const [x, y] of [
      [0, dy],
      [dx, 0],
      [-dx, 0],
      [0, -dy],
      [dx, dy],
      [-dx, dy],
      [dx, -dy],
      [-dx, -dy],
    ]) {
      yield { x, y };
    }
  }
}

/**
 * Wohin ein neues Kartenzeichen kommt: in die Mitte des Ausschnitts, oder
 * wenn dort schon eines liegt, auf den nächsten freien Platz daneben. Der
 * Abstand gilt in Bildschirmpixeln, damit Zeichen und Kasten auf jeder
 * Zoomstufe frei stehen. Sind alle Plätze belegt, bleibt es die Mitte.
 */
export function freePosition(view: MapView, taken: LatLng[]): LatLng {
  const mpp = metersPerPixel(view.lat, view.zoom);
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * Math.cos((view.lat * Math.PI) / 180);
  const toPixels = (p: LatLng) => ({
    x: ((p.lng - view.lng) * metersPerDegLng) / mpp,
    y: ((view.lat - p.lat) * metersPerDegLat) / mpp,
  });
  const others = taken.map(toPixels);
  for (const c of candidates()) {
    const free = others.every(
      (o) =>
        Math.abs(o.x - c.x) >= CLEARANCE.x ||
        Math.abs(o.y - c.y) >= CLEARANCE.y,
    );
    if (free) {
      return {
        lat: view.lat - (c.y * mpp) / metersPerDegLat,
        lng: view.lng + (c.x * mpp) / metersPerDegLng,
      };
    }
  }
  return { lat: view.lat, lng: view.lng };
}
