/**
 * UHS-Bereiche (Spezifikation 22): ein benannter Teil einer UHS mit
 * optionaler Zahl an Plätzen und Farbe. Die Farbe ist nur Anzeige, keine
 * Sichtungskategorie (Entscheidung 5).
 */

export const UHS_SECTION_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
  "violet",
  "gray",
] as const;

export type UhsSectionColor = (typeof UHS_SECTION_COLORS)[number];

export const UHS_SECTION_COLOR_LABELS: Record<UhsSectionColor, string> = {
  red: "Rot",
  orange: "Orange",
  yellow: "Gelb",
  green: "Grün",
  blue: "Blau",
  violet: "Violett",
  gray: "Grau",
};

export const UHS_SECTION_NAME_MAX = 60;
export const UHS_SECTION_PLACES_MAX = 999;

/** Die Angaben eines Bereichs bzw. einer Zeile der Standardvorlage. */
export interface UhsSectionInput {
  name: string;
  places: number | null;
  color: UhsSectionColor | null;
}

export const isUhsSectionColor = (value: unknown): value is UhsSectionColor =>
  typeof value === "string" &&
  (UHS_SECTION_COLORS as readonly string[]).includes(value);

/** „3/4“ bei Plätzen, sonst nur die Zahl der Patienten. */
export function occupancyLabel(count: number, places: number | null): string {
  return places === null ? String(count) : `${count}/${places}`;
}

/** Ob ein Bereich mit Plätzen voll oder überbelegt ist. */
export const isFull = (count: number, places: number | null): boolean =>
  places !== null && count >= places;

/** Eine Verweildauer: „0 min“, „42 min“, „1 h 05 min“. */
export function formatStay(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  return `${h} h ${String(minutes % 60).padStart(2, "0")} min`;
}
