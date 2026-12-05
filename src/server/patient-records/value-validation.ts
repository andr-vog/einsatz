import {
  catalogBlock,
  catalogField,
  type FieldType,
} from "@/patient-records/field-catalog";
import type {
  TemplateItem,
  TemplateSnapshot,
} from "@/patient-records/template";
import { ValidationError } from "@/server/validation";

/**
 * Prüft einen Wert für ein Feld einer Vorlagenfassung, bevor er ins
 * Protokoll kommt, und liefert ihn so, wie er gespeichert wird. `null` leert
 * ein Feld. Die Prüfung schützt vor Unsinn und Riesenwerten; was medizinisch
 * stimmt, entscheidet, wer erfasst.
 */

export const VALUE_LIMITS = {
  text: 2_000,
  memo: 10_000,
  choices: 60,
  /** Ein Unterschriftsbild als PNG-Data-URL. */
  signature: 400_000,
  /** Ein Baustein als JSON, Unterschriften eingeschlossen. */
  block: 1_000_000,
  blockDepth: 6,
} as const;

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const NUMBER = /^-?[0-9]{1,6}([.,][0-9]{1,3})?$/;
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

/**
 * Höchstmaße eines Unterschriftsbilds: das Unterschriftsfeld ist 600 × 220
 * groß, mit Luft. Ein kleines, stark gepacktes PNG könnte sonst beim
 * Entpacken (PDF/A, Ansicht) Hunderte MB belegen.
 */
export const SIGNATURE_MAX_WIDTH = 1_200;
export const SIGNATURE_MAX_HEIGHT = 600;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Breite und Höhe aus dem IHDR-Kopf eines PNG als Data-URL, sonst null. */
function pngSize(dataUrl: string): { width: number; height: number } | null {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1, 100);
  const head = Buffer.from(base64, "base64");
  if (
    head.length < 24 ||
    !head.subarray(0, 8).equals(PNG_MAGIC) ||
    head.readUInt32BE(8) !== 13 ||
    head.toString("latin1", 12, 16) !== "IHDR"
  ) {
    return null;
  }
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

function text(value: unknown, what: string, max: number): string {
  if (typeof value !== "string") {
    throw new ValidationError(`${what}: Ungültiger Wert.`);
  }
  if (value.length > max) {
    throw new ValidationError(`${what}: Länger als ${max} Zeichen.`);
  }
  return value;
}

/** Die erlaubten Werte einer Auswahl; `null`, wenn auch Freitext geht. */
function allowedChoices(
  item: TemplateItem,
  snapshot: TemplateSnapshot,
): string[] | null {
  if (item.kind === "custom") return item.choices;
  if (item.kind !== "field") return null;
  const field = catalogField(item.key);
  if (!field || field.freeText) return null;
  if (field.sharedChoices === "statistik-einsatzart") {
    return snapshot.statistics.einsatzart;
  }
  if (field.sharedChoices === "statistik-einsatzkriterien") {
    return snapshot.statistics.einsatzkriterien;
  }
  return [...(field.choices ?? []), ...item.extraChoices];
}

function choice(
  value: unknown,
  what: string,
  allowed: string[] | null,
): string {
  const chosen = text(value, what, VALUE_LIMITS.text);
  if (allowed && chosen !== "" && !allowed.includes(chosen)) {
    throw new ValidationError(`${what}: „${chosen}“ steht nicht zur Auswahl.`);
  }
  return chosen;
}

export function signature(value: unknown, what: string): { image: string } {
  if (
    typeof value !== "object" ||
    value === null ||
    Object.keys(value).join() !== "image"
  ) {
    throw new ValidationError(`${what}: Ungültige Unterschrift.`);
  }
  const image = (value as { image: unknown }).image;
  if (
    typeof image !== "string" ||
    image.length > VALUE_LIMITS.signature ||
    !PNG_DATA_URL.test(image)
  ) {
    throw new ValidationError(`${what}: Ungültige Unterschrift.`);
  }
  const size = pngSize(image);
  if (
    !size ||
    size.width < 1 ||
    size.height < 1 ||
    size.width > SIGNATURE_MAX_WIDTH ||
    size.height > SIGNATURE_MAX_HEIGHT
  ) {
    throw new ValidationError(`${what}: Ungültige Unterschrift.`);
  }
  return { image };
}

/** JSON aus Objekten, Listen, Text, Zahlen und Wahrheitswerten, nicht zu tief. */
function plainJson(value: unknown, depth: number): boolean {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (depth >= VALUE_LIMITS.blockDepth) return false;
  if (Array.isArray(value)) return value.every((v) => plainJson(v, depth + 1));
  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Object.values(value).every((v) => plainJson(v, depth + 1));
  }
  return false;
}

/**
 * Die Form eines Bausteinwerts, wie Erfassung, Ansicht und PDF/A sie
 * erwarten. Fehlt ein Feld auf oberster Ebene, ergänzen die Bausteine den
 * leeren Wert; innen ist jedes Feld so, wie die Erfassung es anlegt.
 */
type Shape = (value: unknown) => boolean;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str: Shape = (v) => typeof v === "string";
const num: Shape = (v) => typeof v === "number";
const bool: Shape = (v) => typeof v === "boolean";
const time: Shape = (v) =>
  typeof v === "string" && !Number.isNaN(Date.parse(v));
const oneOf =
  (...values: string[]): Shape =>
  (v) =>
    typeof v === "string" && values.includes(v);
const list =
  (of: Shape): Shape =>
  (v) =>
    Array.isArray(v) && v.every(of);
const map =
  (of: Shape): Shape =>
  (v) =>
    isRecord(v) && Object.values(v).every(of);
/** Ein Objekt mit diesen Feldern; `optional` dürfen fehlen. */
const obj =
  (fields: Record<string, Shape>, optional = false): Shape =>
  (v) =>
    isRecord(v) &&
    Object.entries(fields).every(([key, shape]) =>
      v[key] === undefined ? optional : shape(v[key]),
    );

const signatureShape: Shape = (v) => {
  try {
    signature(v, "");
    return true;
  } catch {
    return false;
  }
};

const declaration = obj(
  {
    consent: oneOf("ja", "nein"),
    unable: bool,
    understood: bool,
    signature: signatureShape,
  },
  true,
);

const BLOCK_SHAPES: Record<string, Shape> = {
  xabcde: obj(
    {
      assessments: list(
        obj({
          id: str,
          at: time,
          findings: map(list(str)),
          measures: map(list(str)),
          notes: map(str),
          vitals: map(str),
          gcs: map(num),
        }),
      ),
    },
    true,
  ),
  sampler: obj({ choices: map(list(str)), notes: map(str) }, true),
  messwerte: obj(
    {
      columns: list(obj({ id: str, at: time })),
      rows: list(obj({ id: str, label: str })),
      cells: map(map(str)),
    },
    true,
  ),
  massnahmen: obj({ items: list(obj({ id: str, at: time, text: str })) }, true),
  koerperskizze: obj(
    {
      marks: list(
        obj({
          id: str,
          side: oneOf("vorn", "hinten"),
          x: num,
          y: num,
          note: str,
        }),
      ),
    },
    true,
  ),
  verweigerung: declaration,
  einwilligung: declaration,
  aufklaerung: declaration,
};

function block(key: string, value: unknown, what: string): object {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !plainJson(value, 0)
  ) {
    throw new ValidationError(`${what}: Ungültiger Wert.`);
  }
  if (JSON.stringify(value).length > VALUE_LIMITS.block) {
    throw new ValidationError(`${what}: Zu groß.`);
  }
  const shape = catalogBlock(key) ? BLOCK_SHAPES[key] : undefined;
  if (!shape?.(value)) {
    throw new ValidationError(`${what}: Ungültiger Wert.`);
  }
  return value;
}

function typed(
  type: FieldType,
  value: unknown,
  what: string,
  allowed: string[] | null,
): unknown {
  switch (type) {
    case "text":
    case "person":
    case "place":
      return text(value, what, VALUE_LIMITS.text);
    case "memo":
      return text(value, what, VALUE_LIMITS.memo);
    case "choice":
      return choice(value, what, allowed);
    case "multi": {
      if (!Array.isArray(value) || value.length > VALUE_LIMITS.choices) {
        throw new ValidationError(`${what}: Ungültige Auswahl.`);
      }
      const chosen = value.map((v) => choice(v, what, allowed));
      if (new Set(chosen).size !== chosen.length) {
        throw new ValidationError(`${what}: Ein Wert steht doppelt.`);
      }
      return chosen;
    }
    case "number": {
      const number = text(value, what, 20).trim();
      if (number !== "" && !NUMBER.test(number)) {
        throw new ValidationError(`${what}: Keine Zahl.`);
      }
      return number;
    }
    case "date": {
      const date = text(value, what, 10);
      if (date !== "" && !DATE.test(date)) {
        throw new ValidationError(`${what}: Ungültiges Datum.`);
      }
      return date;
    }
    case "datetime": {
      const at = text(value, what, 40);
      if (at !== "" && Number.isNaN(Date.parse(at))) {
        throw new ValidationError(`${what}: Ungültiger Zeitpunkt.`);
      }
      return at === "" ? "" : new Date(at).toISOString();
    }
    case "bool":
      if (typeof value !== "boolean") {
        throw new ValidationError(`${what}: Ja oder nein.`);
      }
      return value;
    case "signature":
      return signature(value, what);
  }
}

/** Der geprüfte Wert für `item`, wie er gespeichert wird. */
export function normalizeRecordValue(
  item: TemplateItem,
  snapshot: TemplateSnapshot,
  value: unknown,
): unknown {
  const what = `„${item.label}“`;
  if (value === null) return null;
  if (item.kind === "block") return block(item.key, value, what);
  const type =
    item.kind === "custom" ? item.type : catalogField(item.key)?.type;
  if (!type) throw new ValidationError(`${what}: Unbekanntes Feld.`);
  return typed(type, value, what, allowedChoices(item, snapshot));
}
