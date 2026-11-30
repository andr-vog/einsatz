import { isValidLatLng } from "@/server/validation";
import type { LatLng } from "./view";

/** Ein Punkt in UTM: Zone, Breitenband und Ost-/Nordwert in Metern. */
export interface UtmPosition {
  zone: number;
  band: string;
  easting: number;
  northing: number;
}

/** UTM (und MGRS) gibt es nur zwischen 80° S und 84° N. */
export const UTM_SOUTH_LIMIT = -80;
export const UTM_NORTH_LIMIT = 84;

const BANDS = "CDEFGHJKLMNPQRSTUVWX";

const A = 6378137;
const F = 1 / 298.257223563;
const K0 = 0.9996;
const FALSE_EASTING = 500000;
const FALSE_NORTHING_SOUTH = 10000000;

// Krüger series to sixth order in n (Karney 2011): accurate to well below a
// millimetre within a zone.
const N = F / (2 - F);
const E = Math.sqrt(F * (2 - F));
const RECTIFYING_RADIUS =
  (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64 + N ** 6 / 256);
const ALPHA = [
  N / 2 -
    (2 / 3) * N ** 2 +
    (5 / 16) * N ** 3 +
    (41 / 180) * N ** 4 -
    (127 / 288) * N ** 5 +
    (7891 / 37800) * N ** 6,
  (13 / 48) * N ** 2 -
    (3 / 5) * N ** 3 +
    (557 / 1440) * N ** 4 +
    (281 / 630) * N ** 5 -
    (1983433 / 1935360) * N ** 6,
  (61 / 240) * N ** 3 -
    (103 / 140) * N ** 4 +
    (15061 / 26880) * N ** 5 +
    (167603 / 181440) * N ** 6,
  (49561 / 161280) * N ** 4 -
    (179 / 168) * N ** 5 +
    (6601661 / 7257600) * N ** 6,
  (34729 / 80640) * N ** 5 - (3418889 / 1995840) * N ** 6,
  (212378941 / 319334400) * N ** 6,
];
const BETA = [
  N / 2 -
    (2 / 3) * N ** 2 +
    (37 / 96) * N ** 3 -
    (1 / 360) * N ** 4 -
    (81 / 512) * N ** 5 +
    (96199 / 604800) * N ** 6,
  (1 / 48) * N ** 2 +
    (1 / 15) * N ** 3 -
    (437 / 1440) * N ** 4 +
    (46 / 105) * N ** 5 -
    (1118711 / 3870720) * N ** 6,
  (17 / 480) * N ** 3 -
    (37 / 840) * N ** 4 -
    (209 / 4480) * N ** 5 +
    (5569 / 90720) * N ** 6,
  (4397 / 161280) * N ** 4 - (11 / 504) * N ** 5 - (830251 / 7257600) * N ** 6,
  (4583 / 161280) * N ** 5 - (108847 / 3991680) * N ** 6,
  (20648693 / 638668800) * N ** 6,
];

const RAD = Math.PI / 180;

/** Längengrad auf −180° bis unter 180°. */
function wrapLongitude(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

/**
 * Die UTM-Zone eines Punkts, mit den Sonderzonen über Südwestnorwegen (32V)
 * und Spitzbergen (31X, 33X, 35X, 37X).
 */
export function utmZone(lat: number, lng: number): number {
  const wrapped = wrapLongitude(lng);
  if (lat >= 56 && lat < 64 && wrapped >= 3 && wrapped < 12) return 32;
  if (lat >= 72 && lat < 84 && wrapped >= 0 && wrapped < 42) {
    if (wrapped < 9) return 31;
    if (wrapped < 21) return 33;
    if (wrapped < 33) return 35;
    return 37;
  }
  return Math.floor((wrapped + 180) / 6) + 1;
}

/** Das Breitenband (C bis X) eines Punkts zwischen 80° S und 84° N. */
export function latitudeBand(lat: number): string | null {
  if (!(lat >= UTM_SOUTH_LIMIT && lat < UTM_NORTH_LIMIT)) return null;
  return BANDS[Math.min(Math.floor((lat - UTM_SOUTH_LIMIT) / 8), 19)];
}

/** Süd- und Nordgrenze eines Breitenbands, oder null für einen anderen Buchstaben. */
export function bandLatitudes(
  band: string,
): { south: number; north: number } | null {
  const index = BANDS.indexOf(band);
  if (index < 0) return null;
  const south = UTM_SOUTH_LIMIT + index * 8;
  return { south, north: band === "X" ? UTM_NORTH_LIMIT : south + 8 };
}

/**
 * Ob eine gelesene Breite zum genannten Band passt. Die Mitte eines grob
 * genannten Quadrats darf knapp über das Band ragen.
 */
export function fitsBand(lat: number, band: string): boolean {
  const limits = bandLatitudes(band);
  return (
    limits !== null && lat >= limits.south - 0.5 && lat <= limits.north + 0.5
  );
}

/** Ob es die Zone im Band gibt: über Spitzbergen fehlen 32X, 34X und 36X. */
export function zoneExists(zone: number, band: string): boolean {
  return (
    zone >= 1 &&
    zone <= 60 &&
    !(band === "X" && (zone === 32 || zone === 34 || zone === 36))
  );
}

/** Der Mittelmeridian einer Zone in Grad. */
function centralMeridian(zone: number): number {
  return zone * 6 - 183;
}

/** Projiziert einen Punkt in seine UTM-Zone; null außerhalb von 80° S bis 84° N. */
export function toUtm(position: LatLng): UtmPosition | null {
  const { lat, lng } = position;
  if (!isValidLatLng(lat, lng)) return null;
  const band = latitudeBand(lat);
  if (band === null) return null;
  const zone = utmZone(lat, lng);
  const { easting, northing } = project(
    lat,
    wrapLongitude(lng - centralMeridian(zone)),
  );
  return {
    zone,
    band,
    easting: easting + FALSE_EASTING,
    northing: lat < 0 ? northing + FALSE_NORTHING_SOUTH : northing,
  };
}

/**
 * Der Nordwert einer Breite auf dem Mittelmeridian (südlich des Äquators mit
 * 10 000 km Versatz), in jeder Zone gleich.
 */
export function centralMeridianNorthing(lat: number): number {
  const { northing } = project(lat, 0);
  return lat < 0 ? northing + FALSE_NORTHING_SOUTH : northing;
}

function project(
  lat: number,
  dLng: number,
): { easting: number; northing: number } {
  const phi = lat * RAD;
  const lambda = dLng * RAD;
  const tau = Math.tan(phi);
  const sigma = Math.sinh(E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)));
  const tauPrime =
    tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
  const cosLambda = Math.cos(lambda);
  const xiPrime = Math.atan2(tauPrime, cosLambda);
  const etaPrime = Math.asinh(
    Math.sin(lambda) / Math.sqrt(tauPrime * tauPrime + cosLambda * cosLambda),
  );
  let xi = xiPrime;
  let eta = etaPrime;
  ALPHA.forEach((alpha, i) => {
    const j = 2 * (i + 1);
    xi += alpha * Math.sin(j * xiPrime) * Math.cosh(j * etaPrime);
    eta += alpha * Math.cos(j * xiPrime) * Math.sinh(j * etaPrime);
  });
  return {
    easting: K0 * RECTIFYING_RADIUS * eta,
    northing: K0 * RECTIFYING_RADIUS * xi,
  };
}

/** Rechnet einen UTM-Ost-/Nordwert einer Zone zurück in WGS 84. */
export function fromUtm(
  zone: number,
  northern: boolean,
  easting: number,
  northing: number,
): LatLng {
  const eta = (easting - FALSE_EASTING) / (K0 * RECTIFYING_RADIUS);
  const xi =
    (northern ? northing : northing - FALSE_NORTHING_SOUTH) /
    (K0 * RECTIFYING_RADIUS);
  let xiPrime = xi;
  let etaPrime = eta;
  BETA.forEach((beta, i) => {
    const j = 2 * (i + 1);
    xiPrime -= beta * Math.sin(j * xi) * Math.cosh(j * eta);
    etaPrime -= beta * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const sinhEtaPrime = Math.sinh(etaPrime);
  const cosXiPrime = Math.cos(xiPrime);
  const tauPrime =
    Math.sin(xiPrime) /
    Math.sqrt(sinhEtaPrime * sinhEtaPrime + cosXiPrime * cosXiPrime);
  let tau = tauPrime;
  for (let i = 0; i < 10; i++) {
    const sigma = Math.sinh(
      E * Math.atanh((E * tau) / Math.sqrt(1 + tau * tau)),
    );
    const tauI =
      tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
    const delta =
      ((tauPrime - tauI) / Math.sqrt(1 + tauI * tauI)) *
      ((1 + (1 - E * E) * tau * tau) /
        ((1 - E * E) * Math.sqrt(1 + tau * tau)));
    tau += delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  const lat = Math.atan(tau) / RAD;
  const lng = wrapLongitude(
    Math.atan2(sinhEtaPrime, cosXiPrime) / RAD + centralMeridian(zone),
  );
  return { lat, lng };
}

const UTM_SPACED =
  /^(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{6}(?:\.\d+)?)\s*[EO]?\s+(\d{1,7}(?:\.\d+)?)\s*N?$/;
const UTM_JOINED = /^(\d{1,2})([C-HJ-NP-X])(\d{6})(\d{6,7})$/;

/**
 * Liest eine UTM-Koordinate mit Zone und Breitenband, etwa
 * „32U 565833 5934035“ (auch mit E/N, ohne Leerzeichen oder mit
 * Nachkommastellen). Null, wenn der Text keine ist oder der Punkt nicht im
 * genannten Band liegt.
 */
export function parseUtm(text: string): LatLng | null {
  const normalized = text.trim().toUpperCase();
  const match = UTM_SPACED.exec(normalized) ?? UTM_JOINED.exec(normalized);
  if (!match) return null;
  const [, zoneText, band, eastingText, northingText] = match;
  const zone = Number(zoneText);
  if (!zoneExists(zone, band)) return null;
  const eastingValue = Number(eastingText);
  // Auch die breitesten Zonen reichen nicht über 100 bis 900 km Ostwert hinaus.
  if (eastingValue < 100000 || eastingValue > 900000) return null;
  const northingValue = Number(northingText);
  if (northingValue >= FALSE_NORTHING_SOUTH) return null;
  const position = fromUtm(zone, band >= "N", eastingValue, northingValue);
  return fitsBand(position.lat, band) ? position : null;
}
