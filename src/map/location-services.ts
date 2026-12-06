import type { LatLng } from "./view";

/** Antwort und Hinweis, solange der What3Words-Schlüssel fehlt. */
export const WHAT3WORDS_NOT_CONFIGURED = "What3Words ist nicht eingerichtet.";

/** Antwort, wenn What3Words die drei Wörter nicht kennt. */
export const WHAT3WORDS_UNKNOWN_WORDS =
  "Diese drei Wörter kennt What3Words nicht.";

/** Hinweis, wenn schon die Anfrage an den eigenen Server scheitert. */
export const SERVER_UNREACHABLE =
  "Keine Verbindung zum Server, bitte noch einmal.";

/** Ein What3Words-Quadrat für die Anzeige, oder ein kurzer Hinweis. */
export type What3WordsResult =
  | { words: string; nearestPlace: string; lat: number; lng: number }
  | { error: string };

/** Die nächste Adresse zu einem Punkt, oder ein kurzer Hinweis. */
export type NearestAddressResult =
  | { label: string; lat: number; lng: number }
  | { error: string };

/**
 * Was die Lagekarte über einen Punkt bei externen Diensten erfragen kann,
 * jeweils nur auf Knopfdruck und über den Server. Ansichtslinks bekommen
 * keine.
 */
export interface LocationServices {
  /** What3Words; ohne W3W_API_KEY `null`. */
  what3words: {
    wordsAt: (position: LatLng) => Promise<What3WordsResult>;
    positionOf: (words: string) => Promise<What3WordsResult>;
  } | null;
  /** Die Rückwärtssuche der Adresssuche. */
  nearestAddress: (position: LatLng) => Promise<NearestAddressResult>;
}
