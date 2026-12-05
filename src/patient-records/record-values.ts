import { catalogBlock, catalogField, type FieldType } from "./field-catalog";
import type { TemplateContent, TemplateItem } from "./template";

/**
 * Die Werte eines Patientenprotokolls (Spezifikation 20, Etappe 3). Jedes
 * Feld einer Vorlage hat einen Schlüssel – Katalogschlüssel, Kennung eines
 * eigenen Felds oder eines Bausteins –, unter dem sein Wert liegt; ein Wert
 * ist JSON: Text als Zeichenkette, Mehrfachauswahl als Liste, Ja/Nein als
 * Wahrheitswert, eine Unterschrift als Bild, ein Baustein als Objekt.
 */

/** Eine Unterschrift am Gerät, fest als Bild gespeichert (Entscheidung 6). */
export interface SignatureValue {
  /** `data:image/png;base64,…` */
  image: string;
}

export type RecordValue = unknown;

export type RecordValues = Record<string, RecordValue>;

/** Der Schlüssel, unter dem der Wert eines Felds der Vorlage liegt. */
export function itemKey(item: TemplateItem): string {
  return item.kind === "custom" ? item.id : item.key;
}

/** Alle Felder einer Vorlage nach ihrem Schlüssel. */
export function templateItems(
  content: TemplateContent,
): Map<string, TemplateItem> {
  return new Map(
    content.sections.flatMap((s) => s.items).map((i) => [itemKey(i), i]),
  );
}

/** Der Grundtyp eines Felds; `null` für einen Baustein. */
export function itemType(item: TemplateItem): FieldType | null {
  if (item.kind === "custom") return item.type;
  if (item.kind === "field") return catalogField(item.key)?.type ?? null;
  return null;
}

/**
 * Ob ein Wert leer ist: nichts, „nein“, leerer Text, leere Liste oder ein
 * Objekt aus lauter leeren Werten.
 */
export function isEmptyValue(value: RecordValue): boolean {
  if (value === null || value === undefined || value === false) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.every(isEmptyValue);
  if (typeof value === "object") {
    return Object.values(value as object).every(isEmptyValue);
  }
  return false;
}

export function isSignature(value: unknown): value is SignatureValue {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SignatureValue).image === "string" &&
    (value as SignatureValue).image.startsWith("data:image/png;base64,")
  );
}

/** Die Beschriftung eines Schlüssels in einer Vorlage, sonst im Katalog. */
export function keyLabel(content: TemplateContent, key: string): string {
  const item = templateItems(content).get(key);
  if (item) return item.label;
  return catalogField(key)?.label ?? catalogBlock(key)?.label ?? key;
}

/** Die Felder mit Namen oder Anschrift (Erhöhte Vertraulichkeit). */
export function isConfidentialKey(key: string): boolean {
  return catalogField(key)?.confidential === true;
}

/** Der Schlüssel des Kennzeichens „Erhöhte Vertraulichkeit“. */
export const CONFIDENTIAL_FLAG = "personalien.vertraulich";
