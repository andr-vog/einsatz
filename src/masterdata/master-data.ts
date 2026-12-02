/** Die festen Listen der Stammdaten; im Browser wie auf dem Server gültig. */

export const ORGANIZATIONAL_UNIT_KINDS = {
  ortsverein: "Ortsverein",
  bereitschaft: "Bereitschaft",
  seg: "SEG",
  sonstige: "sonstige",
} as const;

export type OrganizationalUnitKind = keyof typeof ORGANIZATIONAL_UNIT_KINDS;

/** Standard-Besatzung als Führer/Unterführer/Einsatzkräfte. */
export interface Crew {
  leaders: number;
  subLeaders: number;
  crew: number;
}
