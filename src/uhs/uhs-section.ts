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

/** Die Zahlen einer UHS für das Lagebild (Entscheidung 6): keine Nummern, keine Inhalte. */
export interface UhsOccupancyView {
  patients: number;
  /** Angekündigte Patienten, die noch nicht da sind (Etappe 3). */
  announced?: number;
  entrance: number;
  sections: { name: string; count: number; places: number | null }[];
}

/** Die Belegung einer UHS mit ihrem Namen, etwa für die Mobilansicht. */
export interface UhsStationOccupancy extends UhsOccupancyView {
  name: string;
}

/** „1 Patient“, „7 Patienten“, „keine Patienten“. */
export const patientsLabel = (n: number): string =>
  n === 0 ? "keine Patienten" : n === 1 ? "1 Patient" : `${n} Patienten`;

/** Freie Plätze aller Bereiche mit Plätzen; null, wenn keiner Plätze hat. */
export function freePlaces(view: UhsOccupancyView): number | null {
  const counted = view.sections.filter((s) => s.places !== null);
  if (counted.length === 0) return null;
  return counted.reduce(
    (sum, s) => sum + Math.max(0, (s.places ?? 0) - s.count),
    0,
  );
}

/** Unter dem Kartenzeichen: „7 Patienten · 2 angekündigt · 3 Plätze frei“. */
export function uhsSummary(view: UhsOccupancyView): string {
  const free = freePlaces(view);
  return [
    patientsLabel(view.patients),
    view.announced ? `${view.announced} angekündigt` : null,
    free === null ? null : `${free} ${free === 1 ? "Platz" : "Plätze"} frei`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Je Bereich die Belegung: „Eingang 1 · Sichtung 0 · Behandlung liegend 3/4“. */
export function uhsSectionsLine(view: UhsOccupancyView): string {
  return [
    ...(view.entrance > 0 ? [`Eingang ${view.entrance}`] : []),
    ...view.sections.map(
      (s) => `${s.name} ${occupancyLabel(s.count, s.places)}`,
    ),
  ].join(" · ");
}
