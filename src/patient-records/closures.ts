/** Wie ein Patientenprotokoll endet (Spezifikation 20, „Zugriffsdauer“). */
export const CLOSURES = [
  "rettungsdienst",
  "entlassung",
  "verzicht",
  "ohne-patientenkontakt",
] as const;

export type Closure = (typeof CLOSURES)[number];

export const CLOSURE_LABELS: Record<Closure, string> = {
  rettungsdienst: "Übergabe an den Rettungsdienst",
  entlassung: "Entlassung",
  verzicht: "Verzicht",
  "ohne-patientenkontakt": "Ohne Patientenkontakt",
};

/** `P 12`: wie ETB, Listen und Ausdruck ein Protokoll nennen. */
export const recordLabel = (number: number): string => `P ${number}`;
