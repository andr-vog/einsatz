import { isMarkedWhat3Words, looksLikeWhat3Words } from "@/map/coordinates";
import {
  type NearestAddressResult,
  SERVER_UNREACHABLE,
  WHAT3WORDS_NOT_CONFIGURED,
  WHAT3WORDS_UNKNOWN_WORDS,
  type What3WordsResult,
} from "@/map/location-services";
import type { LatLng } from "@/map/view";
import type { LocateResult } from "./IncidentForm";

/** Womit „Auf Karte suchen“ einen Ort findet. */
export interface LocateDeps {
  /** Die Adresssuche mit den Regeln des Aufrufers (etwa 25 km um die Kartenmitte). */
  searchAddress: (address: string) => Promise<LocateResult>;
  /** What3Words und die Rückwärtssuche; ohne W3W_API_KEY `null`. */
  what3words: {
    positionOf: (words: string) => Promise<What3WordsResult>;
    nearestAddress: (position: LatLng) => Promise<NearestAddressResult>;
  } | null;
}

/**
 * „Auf Karte suchen“ für den Ort eines Einsatzes. Eine What3Words-Adresse
 * löst What3Words genau auf; die Rückwärtssuche ergänzt Straße und
 * Hausnummer, damit Kräfte ohne What3Words-App den Ort lesen können. Drei
 * Wörter ohne „///“ können auch eine Adresse sein („Joh.Seb.Bach“): kennt
 * What3Words sie nicht (oder ist es nicht eingerichtet), sucht die
 * Adresssuche. Alles andere geht an die
 * Adresssuche.
 */
export async function locateSite(
  address: string,
  deps: LocateDeps,
): Promise<LocateResult> {
  const text = address.trim();
  try {
    if (isMarkedWhat3Words(text)) {
      if (!deps.what3words) return { error: WHAT3WORDS_NOT_CONFIGURED };
      return await resolveWords(text, deps.what3words);
    }
    if (looksLikeWhat3Words(text) && deps.what3words) {
      const resolved = await resolveWords(text, deps.what3words);
      // Nur unbekannte Wörter können eine Adresse sein; andere Fehler
      // (Kontingent, nicht erreichbar) gelten der What3Words-Adresse.
      if (
        !("error" in resolved && resolved.error === WHAT3WORDS_UNKNOWN_WORDS)
      ) {
        return resolved;
      }
    }
    return await deps.searchAddress(text);
  } catch {
    return { error: SERVER_UNREACHABLE };
  }
}

async function resolveWords(
  words: string,
  what3words: NonNullable<LocateDeps["what3words"]>,
): Promise<LocateResult> {
  const square = await what3words.positionOf(words);
  if ("error" in square) return square;
  const position = { lat: square.lat, lng: square.lng };
  const nearest = await what3words.nearestAddress(position);
  const tag = `(///${square.words})`;
  const place =
    "label" in nearest
      ? nearest.label
      : square.nearestPlace
        ? `nahe ${square.nearestPlace}`
        : null;
  return {
    hit: { label: `///${square.words}`, ...position },
    what3words: true,
    address: place ? `${place} ${tag}` : tag,
  };
}
