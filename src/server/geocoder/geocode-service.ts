import { shouldGeocode } from "@/map/search";
import { isValidLatLng } from "@/server/validation";
import { type Geocoder, type GeoHit, RateGate } from "./geocoder";
import { photonGeocoder } from "./photon";

/** Längere Anfragen ergeben keine Treffer, ohne Photon zu fragen. */
const MAX_GEOCODE_QUERY_LENGTH = 200;

// Serverweites Rate-Limit ~1 req/s über eine Container-Instanz – geteilt von der
// Führungs-Action und den Token-Routen, damit alle zusammen den externen
// Geocoder schonen. Die Token-Routen der Ansichtslinks gehen vorher
// zusätzlich durch ein eigenes, langsameres Limit, damit den angemeldeten
// Nutzern mindestens zwei Drittel bleiben. An globalThis gepinnt, um
// HMR/Modul-Neuladen zu überstehen.
const globalForGate = globalThis as unknown as {
  s2GeocodeGate?: RateGate;
  tokenLinkGeocodeGate?: RateGate;
};
globalForGate.s2GeocodeGate ??= new RateGate(1000);
globalForGate.tokenLinkGeocodeGate ??= new RateGate(3000);
export const geocodeGate = globalForGate.s2GeocodeGate;
export const tokenLinkGeocodeGate = globalForGate.tokenLinkGeocodeGate;

/**
 * Adress-Suche mit Guard (Anfragen, die kein Text, zu kurz oder zu lang sind,
 * unterdrückt), Rate-Limit und Fehler-Degradierung (bei Geocoder-Fehler leere
 * Liste, damit die Objektsuche nutzbar bleibt). Der Geocoder ist für Tests
 * injizierbar; mit `near` bevorzugt er Treffer nahe diesem Punkt.
 */
export async function geocodeQuery(
  query: unknown,
  geocoder: Geocoder = photonGeocoder,
  near?: unknown,
): Promise<GeoHit[]> {
  if (typeof query !== "string") return [];
  const q = query.trim();
  if (!isWorthGeocoding(q)) return [];
  if (!geocodeGate.tryAcquire()) return [];
  try {
    return await geocoder.geocode(q, validPoint(near));
  } catch {
    return [];
  }
}

/**
 * Adress-Suche über einen Ansichtslink: zuerst das eigene Limit
 * der Token-Routen, dann das gemeinsame. In dieser Reihenfolge belegt eine
 * abgewiesene Token-Suche nie einen Platz, der angemeldeten Nutzern fehlt.
 */
export async function geocodeQueryForTokenLink(
  query: string,
  geocoder: Geocoder = photonGeocoder,
): Promise<GeoHit[]> {
  if (!isWorthGeocoding(query.trim())) return [];
  if (!tokenLinkGeocodeGate.tryAcquire()) return [];
  return geocodeQuery(query, geocoder);
}

/** Antwort der Rückwärtssuche: die nächste Adresse oder ein kurzer Hinweis. */
export type NearestAddressAnswer = { address: GeoHit } | { error: string };

/**
 * Die nächste Adresse zu einem Punkt (Rückwärtssuche), mit Prüfung des
 * Punkts, dem Rate-Limit der Adresssuche (derselbe Dienst) und
 * Fehler-Degradierung.
 */
export async function nearestAddress(
  position: unknown,
  geocoder: Geocoder = photonGeocoder,
): Promise<NearestAddressAnswer> {
  const point = validPoint(position);
  if (!point) return { error: "Ungültige Koordinaten." };
  if (!geocodeGate.tryAcquire()) {
    return {
      error: "Adresssuche: zu viele Anfragen, bitte gleich noch einmal.",
    };
  }
  try {
    const address = await geocoder.reverse(point);
    return address
      ? { address }
      : { error: "Keine Adresse im Umkreis von 100 m." };
  } catch (error) {
    // Photon braucht keinen Schlüssel; die Meldung nennt Status oder Netzfehler.
    console.warn(
      `Rückwärtssuche gescheitert: ${error instanceof Error ? error.message : error}`,
    );
    return { error: "Die Adresssuche ist gerade nicht erreichbar." };
  }
}

/** Ein Punkt aus der Action-Grenze, nur wenn er gültig ist; sonst keiner. */
function validPoint(value: unknown): { lat: number; lng: number } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { lat, lng } = value as { lat?: unknown; lng?: unknown };
  return isValidLatLng(lat, lng)
    ? { lat: lat as number, lng: lng as number }
    : undefined;
}

function isWorthGeocoding(trimmedQuery: string): boolean {
  return (
    shouldGeocode(trimmedQuery) &&
    [...trimmedQuery].length <= MAX_GEOCODE_QUERY_LENGTH
  );
}
