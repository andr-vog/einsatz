import { looksLikeWhat3Words } from "@/map/coordinates";

/** Ein What3Words-Quadrat: die drei Wörter, der nächste Ort und sein Mittelpunkt. */
export interface What3WordsSquare {
  words: string;
  nearestPlace: string;
  lat: number;
  lng: number;
}

/** Austauschbarer What3Words-Dienst, in Tests durch einen Fake ersetzt. */
export interface What3WordsClient {
  /** Die deutschen drei Wörter des Quadrats, in dem der Punkt liegt. */
  wordsAt(position: { lat: number; lng: number }): Promise<What3WordsSquare>;
  /** Das Quadrat zu drei Wörtern (in jeder Sprache). */
  positionOf(words: string): Promise<What3WordsSquare>;
}

/**
 * Eine abgelehnte oder unlesbare Antwort. Sie nennt nur den Fehlercode des
 * Dienstes (oder den HTTP-Status), nie die URL, den Schlüssel oder den Text
 * der Antwort.
 */
export class What3WordsError extends Error {
  constructor(readonly code: string) {
    super(`What3Words-Fehler: ${code}`);
    this.name = "What3WordsError";
  }
}

/**
 * Die drei Wörter in der Form, die der Dienst erwartet: ohne „///“, klein
 * geschrieben. Null, wenn der Text keine What3Words-Adresse sein kann.
 */
export function normalizeWords(text: unknown): string | null {
  if (typeof text !== "string" || !looksLikeWhat3Words(text)) return null;
  return text
    .trim()
    .replace(/^\/\/\//, "")
    .toLowerCase();
}

const W3W_URL = "https://api.what3words.com/v3";
const FETCH_TIMEOUT_MS = 10_000;

/**
 * Der What3Words-Dienst über seine HTTP-API (v3). Der Schlüssel geht nur im
 * Header `X-Api-Key` mit, nie in der URL: so steht er in keinem Log, das
 * URLs aufschreibt, und in keiner Fehlermeldung.
 */
export function createWhat3WordsApi(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): What3WordsClient {
  const request = async (path: string, params: Record<string, string>) => {
    const query = new URLSearchParams({ ...params, format: "json" });
    const response = await fetchImpl(`${W3W_URL}/${path}?${query}`, {
      headers: { "X-Api-Key": apiKey },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new What3WordsError(errorCode(json) ?? `HTTP ${response.status}`);
    }
    return squareOf(json);
  };
  return {
    wordsAt: ({ lat, lng }) =>
      request("convert-to-3wa", {
        coordinates: `${Number(lat.toFixed(6))},${Number(lng.toFixed(6))}`,
        language: "de",
      }),
    positionOf: (words) => request("convert-to-coordinates", { words }),
  };
}

function errorCode(json: unknown): string | null {
  const code = (json as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === "string" && /^\w{1,40}$/.test(code) ? code : null;
}

function squareOf(json: unknown): What3WordsSquare {
  const answer = json as {
    words?: unknown;
    nearestPlace?: unknown;
    coordinates?: { lat?: unknown; lng?: unknown };
  } | null;
  const lat = answer?.coordinates?.lat;
  const lng = answer?.coordinates?.lng;
  if (
    typeof answer?.words !== "string" ||
    typeof lat !== "number" ||
    typeof lng !== "number"
  ) {
    throw new What3WordsError("BadResponse");
  }
  return {
    words: answer.words,
    nearestPlace:
      typeof answer.nearestPlace === "string" ? answer.nearestPlace : "",
    lat,
    lng,
  };
}
