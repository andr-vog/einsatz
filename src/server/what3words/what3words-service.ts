import {
  WHAT3WORDS_NOT_CONFIGURED,
  WHAT3WORDS_UNKNOWN_WORDS,
} from "@/map/location-services";
import { RateGate } from "@/server/geocoder/geocoder";
import { serviceKey } from "@/server/settings/service-keys";
import { isValidLatLng } from "@/server/validation";
import {
  createWhat3WordsApi,
  normalizeWords,
  type What3WordsClient,
  What3WordsError,
  type What3WordsSquare,
} from "./what3words";

/** Antwort des What3Words-Dienstes: das Quadrat oder ein kurzer Hinweis. */
export type What3WordsAnswer = { square: What3WordsSquare } | { error: string };

export { WHAT3WORDS_NOT_CONFIGURED };

// Eigenes Limit, getrennt von der Adresssuche: What3Words erlaubt dem
// kleinsten Tarif 5 Anfragen je Sekunde; 4 je Sekunde lassen Luft. An
// globalThis gepinnt, um HMR/Modul-Neuladen zu überstehen.
const globalForGate = globalThis as unknown as { what3wordsGate?: RateGate };
globalForGate.what3wordsGate ??= new RateGate(250);
export const what3wordsGate = globalForGate.what3wordsGate;

/** Der Schlüssel aus `W3W_API_KEY` oder den Einstellungen, oder null. */
function what3wordsApiKey(): string | null {
  return serviceKey("W3W_API_KEY");
}

/** Der Dienst mit dem Schlüssel; ohne Schlüssel keiner. */
export function what3wordsClient(): What3WordsClient | null {
  const key = what3wordsApiKey();
  return key ? createWhat3WordsApi(key) : null;
}

/** Was Admins über What3Words wissen müssen; mit Schlüssel `null`. */
export function what3wordsProblem(): string | null {
  return what3wordsApiKey()
    ? null
    : "What3Words ist nicht eingerichtet: Schlüssel fehlt (unter Einstellungen hinterlegen oder W3W_API_KEY setzen). Alles andere funktioniert ohne.";
}

/** Die drei Wörter eines Punkts; nur nach Prüfung der Eingabe und im Rate-Limit. */
export async function wordsAt(
  position: unknown,
  client: What3WordsClient | null = what3wordsClient(),
): Promise<What3WordsAnswer> {
  const { lat, lng } = (position ?? {}) as { lat?: unknown; lng?: unknown };
  if (!isValidLatLng(lat, lng)) return { error: "Ungültige Koordinaten." };
  return ask(client, (c) =>
    c.wordsAt({ lat: lat as number, lng: lng as number }),
  );
}

/** Der Punkt zu drei Wörtern; nur nach Prüfung der Eingabe und im Rate-Limit. */
export async function positionOf(
  words: unknown,
  client: What3WordsClient | null = what3wordsClient(),
): Promise<What3WordsAnswer> {
  const normalized = normalizeWords(words);
  if (!normalized) return { error: "Keine What3Words-Adresse." };
  return ask(client, (c) => c.positionOf(normalized));
}

async function ask(
  client: What3WordsClient | null,
  request: (client: What3WordsClient) => Promise<What3WordsSquare>,
): Promise<What3WordsAnswer> {
  if (!client) return { error: WHAT3WORDS_NOT_CONFIGURED };
  if (!what3wordsGate.tryAcquire()) {
    return {
      error: "What3Words: zu viele Anfragen, bitte gleich noch einmal.",
    };
  }
  try {
    return { square: await request(client) };
  } catch (error) {
    // Nur der Code, nie die Meldung: die könnte eine URL oder Antwort enthalten.
    const code =
      error instanceof What3WordsError
        ? error.code
        : error instanceof Error
          ? error.name
          : "Unbekannt";
    console.warn(`What3Words-Anfrage gescheitert: ${code}`);
    return { error: hintFor(code) };
  }
}

function hintFor(code: string): string {
  switch (code) {
    case "BadWords":
      return WHAT3WORDS_UNKNOWN_WORDS;
    case "BadCoordinates":
      return "Ungültige Koordinaten.";
    case "QuotaExceeded":
      return "What3Words lehnt die Anfrage ab (Kontingent oder Tarif).";
    case "InvalidKey":
    case "MissingKey":
      return "What3Words lehnt den Schlüssel ab.";
    default:
      return "What3Words ist gerade nicht erreichbar.";
  }
}
