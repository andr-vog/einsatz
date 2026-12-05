/**
 * Die Nummer eines Rahmeneinsatzes: Jahr der Anlage und laufende Nummer im
 * Jahr, z. B. „2026-014“. Mit ihr sind „P 12“ und „E 3“ eindeutig.
 */
export function frameOperationNumber(year: number, number: number): string {
  return `${year}-${String(number).padStart(3, "0")}`;
}

/** „2026-014 / P 12“: ein Patientenprotokoll oder Einsatz über alle Rahmeneinsätze. */
export function withFrameOperationNumber(
  frameOperationNumber: string,
  label: string,
): string {
  return `${frameOperationNumber} / ${label}`;
}
