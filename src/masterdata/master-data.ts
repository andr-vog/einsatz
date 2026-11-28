/** Die festen Listen der Stammdaten; im Browser wie auf dem Server gültig. */

export const VEHICLE_TYPES = [
  "KTW",
  "RTW",
  "NEF",
  "GW-San",
  "ELW",
  "MTW",
  "sonstiges",
] as const;

export type VehicleType = (typeof VEHICLE_TYPES)[number];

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

export const formatCrew = ({ leaders, subLeaders, crew }: Crew) =>
  `${leaders}/${subLeaders}/${crew}`;
