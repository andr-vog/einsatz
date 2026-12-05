import {
  CATALOG_BLOCKS,
  catalogField,
  hasChoices,
  isCustomFieldType,
} from "@/patient-records/field-catalog";
import type {
  TemplateContent,
  TemplateCustomItem,
  TemplateItem,
  TemplateSection,
} from "@/patient-records/template";
import { ValidationError } from "@/server/validation";

/** Obergrenzen gegen versehentlich oder böswillig riesige Vorlagen. */
export const TEMPLATE_LIMITS = {
  sections: 40,
  itemsPerSection: 80,
  label: 120,
  choices: 60,
} as const;

const SECTION_ID = /^[a-z0-9-]{1,40}$/;
const CUSTOM_ID = /^eigen-[a-z0-9-]{1,40}$/;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function label(value: unknown, what: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`${what} braucht eine Beschriftung.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > TEMPLATE_LIMITS.label) {
    throw new ValidationError(
      `${what}: Die Beschriftung ist länger als ${TEMPLATE_LIMITS.label} Zeichen.`,
    );
  }
  return trimmed;
}

function choiceList(value: unknown, what: string, taken: string[] = []) {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${what}: Ungültige Auswahlwerte.`);
  }
  if (value.length > TEMPLATE_LIMITS.choices) {
    throw new ValidationError(
      `${what}: Höchstens ${TEMPLATE_LIMITS.choices} Auswahlwerte.`,
    );
  }
  const seen = new Set(taken);
  return value.map((choice) => {
    const text = label(choice, `${what}: Ein Auswahlwert`);
    if (seen.has(text)) {
      throw new ValidationError(
        `${what}: Der Auswahlwert „${text}“ steht doppelt.`,
      );
    }
    seen.add(text);
    return text;
  });
}

function required(value: unknown, what: string): boolean {
  if (typeof value !== "boolean") {
    throw new ValidationError(`${what}: „Pflicht“ muss ja oder nein sein.`);
  }
  return value;
}

/**
 * Prüft ein eigenes Feld (`eigen-…`) einer Vorlage oder eines Rahmeneinsatzes
 * und gibt es bereinigt zurück; `used` sammelt die Kennungen.
 */
export function customItem(
  raw: Record<string, unknown>,
  used: Set<string>,
): TemplateCustomItem {
  if (typeof raw.id !== "string" || !CUSTOM_ID.test(raw.id)) {
    throw new ValidationError("Ungültige Kennung eines eigenen Felds.");
  }
  if (used.has(raw.id)) {
    throw new ValidationError(
      "Ein eigenes Feld steht mehrfach in der Vorlage.",
    );
  }
  used.add(raw.id);
  const what = `Eigenes Feld „${typeof raw.label === "string" ? raw.label.trim() : ""}“`;
  if (!isCustomFieldType(raw.type)) {
    throw new ValidationError(`${what}: Unbekannter Feldtyp.`);
  }
  const choices = choiceList(raw.choices, what);
  if (hasChoices(raw.type) && choices.length === 0) {
    throw new ValidationError(`${what} braucht mindestens einen Auswahlwert.`);
  }
  if (!hasChoices(raw.type) && choices.length > 0) {
    throw new ValidationError(`${what} hat keine Auswahlwerte.`);
  }
  return {
    kind: "custom",
    id: raw.id,
    type: raw.type,
    label: label(raw.label, "Ein eigenes Feld"),
    required: required(raw.required, what),
    choices,
  };
}

function item(raw: unknown, used: Set<string>): TemplateItem {
  if (!isRecord(raw)) throw new ValidationError("Ungültiges Feld.");
  switch (raw.kind) {
    case "field": {
      const known =
        typeof raw.key === "string" ? catalogField(raw.key) : undefined;
      if (!known) {
        throw new ValidationError(`Unbekanntes Katalogfeld „${raw.key}“.`);
      }
      const what = `Feld „${known.label}“`;
      if (used.has(known.key)) {
        throw new ValidationError(`${what} steht mehrfach in der Vorlage.`);
      }
      used.add(known.key);
      const extendable =
        hasChoices(known.type) && !known.fixedChoices && !known.sharedChoices;
      const extraChoices = choiceList(
        raw.extraChoices,
        what,
        known.choices ? [...known.choices] : [],
      );
      if (!extendable && extraChoices.length > 0) {
        throw new ValidationError(
          `${what} lässt sich nicht um Auswahlwerte ergänzen.`,
        );
      }
      return {
        kind: "field",
        key: known.key,
        label: label(raw.label, what),
        required: required(raw.required, what),
        extraChoices,
      };
    }
    case "custom":
      return customItem(raw, used);
    case "block": {
      const known = CATALOG_BLOCKS.find((block) => block.key === raw.key);
      if (!known) {
        throw new ValidationError(`Unbekannter Baustein „${raw.key}“.`);
      }
      const what = `Baustein „${known.label}“`;
      if (used.has(`baustein:${known.key}`)) {
        throw new ValidationError(`${what} steht mehrfach in der Vorlage.`);
      }
      used.add(`baustein:${known.key}`);
      return { kind: "block", key: known.key, label: label(raw.label, what) };
    }
    default:
      throw new ValidationError("Ungültiges Feld.");
  }
}

function section(raw: unknown, used: Set<string>, ids: Set<string>) {
  if (!isRecord(raw)) throw new ValidationError("Ungültiger Abschnitt.");
  if (typeof raw.id !== "string" || !SECTION_ID.test(raw.id)) {
    throw new ValidationError("Ungültige Kennung eines Abschnitts.");
  }
  if (ids.has(raw.id)) {
    throw new ValidationError("Ein Abschnitt steht mehrfach in der Vorlage.");
  }
  ids.add(raw.id);
  const title = label(raw.title, "Ein Abschnitt");
  if (!Array.isArray(raw.items)) {
    throw new ValidationError(`Abschnitt „${title}“: Ungültige Felder.`);
  }
  if (raw.items.length > TEMPLATE_LIMITS.itemsPerSection) {
    throw new ValidationError(
      `Abschnitt „${title}“: Höchstens ${TEMPLATE_LIMITS.itemsPerSection} Felder.`,
    );
  }
  const result: TemplateSection = {
    id: raw.id,
    title,
    items: raw.items.map((entry) => item(entry, used)),
  };
  return result;
}

/**
 * Prüft einen Vorlageninhalt aus dem Admin und gibt ihn bereinigt zurück:
 * nur bekannte Eigenschaften, Beschriftungen ohne Rand. Wirft
 * {@link ValidationError} mit einer Meldung für den Admin.
 */
export function assertTemplateContent(raw: unknown): TemplateContent {
  if (!isRecord(raw) || !Array.isArray(raw.sections)) {
    throw new ValidationError("Ungültige Vorlage.");
  }
  if (raw.sections.length > TEMPLATE_LIMITS.sections) {
    throw new ValidationError(
      `Eine Vorlage hat höchstens ${TEMPLATE_LIMITS.sections} Abschnitte.`,
    );
  }
  const used = new Set<string>();
  const ids = new Set<string>();
  return {
    sections: raw.sections.map((entry) => section(entry, used, ids)),
  };
}

/** Ob eine Vorlage mindestens ein Feld hat: Erst dann lässt sie sich veröffentlichen. */
export function hasAnyItem(content: TemplateContent): boolean {
  return content.sections.some((s) => s.items.length > 0);
}
