/** Ein Punkt einer Fahrzeugspur. */
export interface TrackPoint {
  lat: number;
  lng: number;
  at: Date;
}

/** Die Spur eines Kartenzeichens mit Traccar-Gerät in einem Rahmeneinsatz. */
export interface Track {
  mapSymbolId: string;
  traccarDeviceId: number;
  /** Die jüngste Bezeichnung des Kartenzeichens, als sie aufgezeichnet wurde. */
  label: string;
  /** Zeitlich aufsteigend. */
  points: TrackPoint[];
}

/** Ein neuer Punkt zählt erst ab dieser Strecke zum letzten … */
export const MIN_TRACK_STEP_M = 25;
/** … oder nach dieser Zeit, damit auch ein stehendes Fahrzeug belegt ist. */
export const MAX_TRACK_GAP_MS = 5 * 60_000;

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Entfernung zweier Punkte auf der Kugel in Metern (Haversine). */
export function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Ob `next` nach `last` als neuer Punkt der Spur gilt. */
export function isTrackStep(
  last: TrackPoint | undefined,
  next: TrackPoint,
): boolean {
  if (!last) return true;
  if (next.at <= last.at) return false;
  return (
    distanceMeters(last, next) >= MIN_TRACK_STEP_M ||
    next.at.getTime() - last.at.getTime() >= MAX_TRACK_GAP_MS
  );
}

/** Die Länge einer Spur in Metern. */
export function trackLength(points: TrackPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distanceMeters(points[i - 1], points[i]);
  }
  return total;
}

/** „12,3 km“ bzw. „850 m“. */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} km`;
}

/**
 * Farben der Spuren, gut unterscheidbar auf Karte und Papier; die n-te Spur
 * eines Rahmeneinsatzes nimmt die n-te Farbe, danach wieder von vorn.
 */
export const TRACK_COLORS = [
  "#1f77b4",
  "#d62728",
  "#2ca02c",
  "#9467bd",
  "#ff7f0e",
  "#17becf",
  "#8c564b",
  "#e377c2",
] as const;

export const trackColor = (index: number) =>
  TRACK_COLORS[index % TRACK_COLORS.length];
