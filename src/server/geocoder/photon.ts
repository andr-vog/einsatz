import type { Geocoder, GeoHit } from "./geocoder";

interface PhotonFeature {
  geometry?: { type?: string; coordinates?: [number, number] };
  properties?: Record<string, string | undefined>;
}

/** Übersetzt eine Photon-GeoJSON-Antwort in Treffer (rein, testbar). */
export function mapPhotonFeatures(json: {
  features?: PhotonFeature[];
}): GeoHit[] {
  return (json.features ?? [])
    .filter(
      (
        f,
      ): f is PhotonFeature & { geometry: { coordinates: [number, number] } } =>
        f.geometry?.type === "Point" &&
        Array.isArray(f.geometry?.coordinates) &&
        f.geometry.coordinates.length === 2 &&
        typeof f.geometry.coordinates[0] === "number" &&
        typeof f.geometry.coordinates[1] === "number",
    )
    .map((feature) => {
      const p = feature.properties ?? {};
      const label = [p.name, p.street, p.postcode, p.city, p.state, p.country]
        .filter(Boolean)
        .join(", ");
      const [lng, lat] = feature.geometry.coordinates;
      return { label: label || "Unbenannter Ort", lat, lng };
    });
}

/**
 * Die nächste Adresse aus einer Photon-Antwort der Rückwärtssuche: Straße mit
 * Hausnummer, Postleitzahl und Ort. Der Name eines Hauses (etwa eines
 * Geschäfts) zählt nur, wenn es keine Straße hat.
 */
export function mapPhotonAddress(json: {
  features?: PhotonFeature[];
}): GeoHit | null {
  // Beschriftung und Punkt aus demselben Feature: dem ersten mit Punkt.
  const feature = json.features?.find(
    (f) => mapPhotonFeatures({ features: [f] }).length > 0,
  );
  if (!feature) return null;
  const [hit] = mapPhotonFeatures({ features: [feature] });
  const p = feature.properties ?? {};
  const street = p.street ?? (p.type === "street" ? p.name : undefined);
  const line = street
    ? [street, p.housenumber].filter(Boolean).join(" ")
    : p.name;
  const place = [p.postcode, p.city].filter(Boolean).join(" ");
  const label = [line, place].filter(Boolean).join(", ");
  return { ...hit, label: label || hit.label };
}

const PHOTON_URL = "https://photon.komoot.io/api";
const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";

/**
 * Die URL der Rückwärtssuche. Gefragt ist die Adresse am Punkt, nicht die
 * nächste Ortschaft: nur Häuser und Straßen, und höchstens 100 m entfernt
 * (`radius` in km). Weiter weg wäre es die Adresse eines anderen Orts als
 * der Einsatzstelle; dann lieber keine.
 */
export function photonReverseUrl(position: {
  lat: number;
  lng: number;
}): string {
  return `${PHOTON_REVERSE_URL}?lat=${position.lat}&lon=${position.lng}&lang=de&limit=1&radius=0.1&layer=house&layer=street`;
}
const USER_AGENT = "einsatz-lagefuehrung (DRK Katastrophenschutz)";
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Die Such-URL: fünf deutsche Treffer, mit `near` bevorzugt die in der Nähe
 * dieses Punkts (Photons Ortsbezug `lat`/`lon`).
 */
export function photonSearchUrl(
  query: string,
  near?: { lat: number; lng: number },
): string {
  const url = `${PHOTON_URL}?q=${encodeURIComponent(query)}&limit=5&lang=de`;
  return near ? `${url}&lat=${near.lat}&lon=${near.lng}` : url;
}

async function photonJson(url: string) {
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Geocoder-Fehler: ${response.status}`);
  return response.json();
}

/** Photon-Geocoder – die dünne, ungetestete HTTP-Grenze. */
export const photonGeocoder: Geocoder = {
  async geocode(query, near): Promise<GeoHit[]> {
    return mapPhotonFeatures(await photonJson(photonSearchUrl(query, near)));
  },
  async reverse(position): Promise<GeoHit | null> {
    return mapPhotonAddress(await photonJson(photonReverseUrl(position)));
  },
};

export const GEOCODER_ATTRIBUTION =
  "Adresssuche © OpenStreetMap-Mitwirkende, via Photon (Komoot)";
