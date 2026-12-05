import type { CustomFieldType, DeclarationText } from "./field-catalog";

/**
 * Der Inhalt einer Protokollvorlage (Spezifikation 20, „Protokollarten und
 * Vorlagen“): Abschnitte mit Feldern in der Reihenfolge der Erfassung.
 */
export interface TemplateContent {
  sections: TemplateSection[];
}

export interface TemplateSection {
  /** Bleibt über Fassungen gleich, damit die Oberfläche Abschnitte wiederfindet. */
  id: string;
  title: string;
  items: TemplateItem[];
}

/** Ein Feld aus dem Katalog; Wert unter dem Katalogschlüssel. */
export interface TemplateCatalogItem {
  kind: "field";
  key: string;
  label: string;
  required: boolean;
  /** Vom Admin ergänzte Auswahlwerte, nach den mitgelieferten. */
  extraChoices: string[];
}

/** Ein eigenes einfaches Feld; Wert unter seiner Kennung. */
export interface TemplateCustomItem {
  kind: "custom";
  /** `eigen-…`, bleibt über Fassungen gleich. */
  id: string;
  type: CustomFieldType;
  label: string;
  required: boolean;
  choices: string[];
}

/** Ein fest eingebauter Fachbaustein; nur die Überschrift ist änderbar. */
export interface TemplateBlockItem {
  kind: "block";
  key: string;
  label: string;
}

export type TemplateItem =
  | TemplateCatalogItem
  | TemplateCustomItem
  | TemplateBlockItem;

/**
 * Was eine Fassung neben dem Inhalt festhält, damit ein Protokoll auch nach
 * 10 Jahren zeigt, was galt: die Erklärungstexte (mit eingesetzter
 * Organisation) und die Statistikwerte zum Zeitpunkt der Veröffentlichung.
 */
export interface TemplateSnapshot {
  organization: string;
  texts: Partial<Record<DeclarationText, { version: number; body: string }>>;
  statistics: PatientStatistics;
}

/** Die anwendungsweit gepflegten Statistikwerte. */
export interface PatientStatistics {
  einsatzart: string[];
  einsatzkriterien: string[];
}

/** Platzhalter für den Organisationsnamen in den Erklärungstexten. */
export const ORGANIZATION_PLACEHOLDER = "{Organisation}";

export function renderDeclarationText(
  body: string,
  organization: string,
): string {
  return body.replaceAll(ORGANIZATION_PLACEHOLDER, organization);
}
