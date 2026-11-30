import { isValidLatLng } from "@/server/validation";
import { parseMgrs } from "./mgrs";
import { parseUtm } from "./utm";
import type { LatLng } from "./view";

/** Längere Eingaben sind keine Koordinate; sie werden gar nicht erst zerlegt. */
export const MAX_COORDINATE_INPUT_LENGTH = 80;

/**
 * Liest eine Koordinate in Dezimalgrad (Punkt oder Komma, mit oder ohne
 * Himmelsrichtung), Grad und Dezimalminuten, Grad/Minuten/Sekunden, UTM oder
 * MGRS. Null, wenn der Text keine eindeutige, gültige Koordinate ist.
 */
export function parseCoordinates(text: string): LatLng | null {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > MAX_COORDINATE_INPUT_LENGTH) {
    return null;
  }
  return parseMgrs(trimmed) ?? parseUtm(trimmed) ?? parseDegrees(trimmed);
}

/** Dezimalgrad mit fünf Nachkommastellen (etwa 1 m), z. B. „53.55108, 9.99368“. */
export function formatDecimalDegrees(position: LatLng): string {
  const fixed = (value: number) => {
    const text = value.toFixed(5);
    return Number(text) === 0 ? "0.00000" : text;
  };
  return `${fixed(position.lat)}, ${fixed(position.lng)}`;
}

/**
 * Grad und Dezimalminuten auf 0,001′ (etwa 2 m), z. B.
 * „53° 33,065′ N, 9° 59,621′ O“.
 */
export function formatDegreesMinutes(position: LatLng): string {
  const part = (value: number, positive: string, negative: string) => {
    const thousandths = Math.round(Math.abs(value) * 60000);
    const degrees = Math.floor(thousandths / 60000);
    const minutes = ((thousandths % 60000) / 1000)
      .toFixed(3)
      .padStart(6, "0")
      .replace(".", ",");
    const direction = value < 0 && thousandths > 0 ? negative : positive;
    return `${degrees}° ${minutes}′ ${direction}`;
  };
  return `${part(position.lat, "N", "S")}, ${part(position.lng, "O", "W")}`;
}

/** Hinweis im Formular eines Einsatzes auf eine What3Words-Adresse, solange es sie nicht auflöst. */
export const WHAT3WORDS_NOT_RESOLVED =
  "What3Words als Ort folgt; in der Kartensuche lässt sich die Adresse schon auflösen.";

const WHAT3WORDS = /^(\/\/\/)?\p{L}+\.\p{L}+\.\p{L}+$/u;

/**
 * Ob der Text eine What3Words-Adresse sein kann: drei Wörter mit Punkten,
 * optional mit „///“. Ohne „///“ kann es auch eine Adresse sein
 * („Joh.Seb.Bach“).
 */
export function looksLikeWhat3Words(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.length <= MAX_COORDINATE_INPUT_LENGTH && WHAT3WORDS.test(trimmed)
  );
}

/** Ob der Text sicher eine What3Words-Adresse ist: drei Wörter mit „///“ davor. */
export function isMarkedWhat3Words(text: string): boolean {
  return looksLikeWhat3Words(text) && text.trim().startsWith("///");
}

type Token =
  | { kind: "number"; value: number; fraction: boolean; signed: -1 | 1 | 0 }
  | { kind: "unit"; unit: "°" | "'" | '"' }
  | { kind: "direction"; direction: "N" | "S" | "E" | "W" }
  | { kind: "separator" };

/** Ein Wert (Breite oder Länge) mit dem, was über seine Achse bekannt ist. */
interface Component {
  value: number;
  axis: "lat" | "lng" | null;
  negative: boolean;
  /** Mit Einheit oder Himmelsrichtung, oder aus mehreren Zahlen. */
  marked: boolean;
  /** Nur eine Zahl und die mit Nachkommastellen. */
  fraction: boolean;
}

// Das letzte Muster fängt jedes andere Zeichen, so bleibt keines unbemerkt.
const TOKEN = /\s+|([-+]?)(\d+(?:[.,]\d+)?)|([°'"])|(\p{L}+)|([,;/])|(.)/gu;

const UNIT_POSITIONS = ["°", "'", '"'] as const;

function parseDegrees(text: string): LatLng | null {
  const tokens = tokenize(text);
  if (!tokens) return null;
  const separators = tokens.filter((t) => t.kind === "separator").length;
  if (separators > 1) return null;

  const candidates: LatLng[] = [];
  if (separators === 1) {
    const at = tokens.findIndex((t) => t.kind === "separator");
    const pair = combine(tokens.slice(0, at), tokens.slice(at + 1));
    if (pair) candidates.push(pair);
  } else {
    for (let at = 1; at < tokens.length; at++) {
      const pair = combine(tokens.slice(0, at), tokens.slice(at));
      if (pair) candidates.push(pair);
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}

function tokenize(text: string): Token[] | null {
  const normalized = text
    .toUpperCase()
    .replace(/[′’‘´`]{2}/g, '"')
    .replace(/[′’‘´`]/g, "'")
    .replace(/''/g, '"')
    .replace(/[″”“]/g, '"')
    .replace(/º/g, "°")
    .replace(/−/g, "-");
  const tokens: Token[] = [];
  for (const match of normalized.matchAll(TOKEN)) {
    const [, sign, number, unit, word, separator, other] = match;
    if (other !== undefined) return null;
    if (number !== undefined) {
      tokens.push({
        kind: "number",
        value: Number(number.replace(",", ".")),
        fraction: /[.,]/.test(number),
        signed: sign === "-" ? -1 : sign === "+" ? 1 : 0,
      });
    } else if (unit !== undefined) {
      tokens.push({ kind: "unit", unit: unit as "°" | "'" | '"' });
    } else if (word !== undefined) {
      const direction = { N: "N", S: "S", E: "E", O: "E", W: "W" }[word] as
        | "N"
        | "S"
        | "E"
        | "W"
        | undefined;
      if (!direction) return null;
      tokens.push({ kind: "direction", direction });
    } else if (separator !== undefined) {
      tokens.push({ kind: "separator" });
    }
  }
  return tokens;
}

/** Ein Wert aus Grad, optional Minuten und Sekunden, mit höchstens einer Himmelsrichtung davor oder danach. */
function parseComponent(tokens: Token[]): Component | null {
  let i = 0;
  let direction: "N" | "S" | "E" | "W" | null = null;
  const first = tokens[i];
  if (first?.kind === "direction") {
    direction = first.direction;
    i++;
  }
  const numbers: { value: number; fraction: boolean }[] = [];
  let signed: -1 | 1 | 0 = 0;
  let units = false;
  while (numbers.length < 3) {
    const token = tokens[i];
    if (token?.kind !== "number") break;
    if (token.signed !== 0) {
      if (numbers.length > 0) return null;
      signed = token.signed;
    }
    numbers.push({ value: token.value, fraction: token.fraction });
    i++;
    const unit = tokens[i];
    if (unit?.kind === "unit") {
      if (unit.unit !== UNIT_POSITIONS[numbers.length - 1]) return null;
      units = true;
      i++;
    }
  }
  if (numbers.length === 0) return null;
  const last = tokens[i];
  if (last?.kind === "direction") {
    if (direction !== null) return null;
    direction = last.direction;
    i++;
  }
  if (i !== tokens.length) return null;
  if (signed !== 0 && direction !== null) return null;

  // Minuten nur nach ganzen Grad, Sekunden nur nach ganzen Minuten.
  for (let k = 1; k < numbers.length; k++) {
    if (numbers[k - 1].fraction || numbers[k].value >= 60) return null;
  }
  const [degrees, minutes, seconds] = numbers.map((n) => n.value);
  return {
    value: degrees + (minutes ?? 0) / 60 + (seconds ?? 0) / 3600,
    axis:
      direction === null
        ? null
        : direction === "N" || direction === "S"
          ? "lat"
          : "lng",
    negative: signed === -1 || direction === "S" || direction === "W",
    marked: units || direction !== null || numbers.length > 1,
    fraction: numbers.length === 1 && numbers[0].fraction,
  };
}

function combine(left: Token[], right: Token[]): LatLng | null {
  const a = parseComponent(left);
  const b = parseComponent(right);
  if (!a || !b) return null;
  if (a.axis !== null && a.axis === b.axis) return null;
  // Zwei bloße Zahlen nur mit Nachkommastellen: „53 10“ oder „12/3“ ist
  // eher eine Hausnummer als eine Koordinate.
  if (!a.marked && !b.marked && !(a.fraction && b.fraction)) {
    return null;
  }
  const [lat, lng] = a.axis === "lng" || b.axis === "lat" ? [b, a] : [a, b];
  const position = {
    lat: lat.negative ? -lat.value : lat.value,
    lng: lng.negative ? -lng.value : lng.value,
  };
  return isValidLatLng(position.lat, position.lng) ? position : null;
}
