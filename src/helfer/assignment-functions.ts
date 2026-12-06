/*
 * Stellen und Funktionen der Einteilung (Spezifikation 24): Wer in der
 * Führung, auf einem Fahrzeug oder Trupp, in einer UHS oder einem
 * Bereitstellungsraum eingeteilt ist, hat dort eine Funktion; die Stärke
 * (F/UF/E) folgt der Funktion und lässt sich je Einteilung ändern.
 */

export type AssignmentFunction =
  | "einsatzleitung"
  | "fuehrungsassistenz"
  | "fahrzeugfuehrer"
  | "helfer"
  | "uhs-leitung"
  | "uhs-helfer"
  | "raumleitung";

export type Strength = "F" | "UF" | "E";

export const STRENGTHS: readonly Strength[] = ["F", "UF", "E"];

/** Wo jemand eingeteilt ist; Stellen sind UHS oder Bereitstellungsraum. */
export type PlaceKind = "fuehrung" | "fahrzeug" | "uhs" | "bereitstellungsraum";

/** Die Funktionen einer Stelle, die erste ist die übliche Leitung. */
export const FUNCTIONS_OF: Record<PlaceKind, readonly AssignmentFunction[]> = {
  fuehrung: ["einsatzleitung", "fuehrungsassistenz"],
  fahrzeug: ["fahrzeugfuehrer", "helfer"],
  uhs: ["uhs-leitung", "uhs-helfer"],
  bereitstellungsraum: ["raumleitung", "helfer"],
};

export const DEFAULT_STRENGTH: Record<AssignmentFunction, Strength> = {
  einsatzleitung: "F",
  fuehrungsassistenz: "UF",
  fahrzeugfuehrer: "UF",
  helfer: "E",
  "uhs-leitung": "UF",
  "uhs-helfer": "E",
  raumleitung: "UF",
};

const LABELS: Record<AssignmentFunction, string> = {
  einsatzleitung: "Einsatzleitung",
  fuehrungsassistenz: "Führungsassistenz",
  fahrzeugfuehrer: "Fahrzeugführer",
  helfer: "Helfer",
  "uhs-leitung": "UHS-Leitung",
  "uhs-helfer": "UHS-Helfer",
  raumleitung: "Raumleitung",
};

/** Fahrzeugart, mit der ein Fahrzeug als Trupp gilt. */
export const TRUPP_TYPE = "Sanitätstrupp";

export const isTrupp = (vehicleType: string): boolean =>
  vehicleType.toLowerCase() === TRUPP_TYPE.toLowerCase();

/** „Fahrzeugführer“, auf einem Trupp „Truppführer“. */
export function functionLabel(
  fn: AssignmentFunction,
  options: { trupp?: boolean } = {},
): string {
  if (fn === "fahrzeugfuehrer" && options.trupp) return "Truppführer";
  return LABELS[fn];
}

export function isAssignmentFunction(
  value: unknown,
): value is AssignmentFunction {
  return typeof value === "string" && Object.hasOwn(LABELS, value);
}

export function isStrength(value: unknown): value is Strength {
  return value === "F" || value === "UF" || value === "E";
}

/** Zählt Einteilungen nach Stärke, wie die Besatzung eines Fahrzeugs. */
export function countStrengths(strengths: readonly Strength[]): {
  leaders: number;
  subLeaders: number;
  crew: number;
} {
  return {
    leaders: strengths.filter((s) => s === "F").length,
    subLeaders: strengths.filter((s) => s === "UF").length,
    crew: strengths.filter((s) => s === "E").length,
  };
}

/** Eine eingeteilte Person in einer Zeile: „Lea Lang (STM) · Helfer (E)“. */
export function assignmentLine(
  person: {
    displayName: string;
    function: AssignmentFunction;
    strength: Strength;
  },
  options: { trupp?: boolean } = {},
): string {
  return `${person.displayName} · ${functionLabel(person.function, options)} (${person.strength})`;
}
