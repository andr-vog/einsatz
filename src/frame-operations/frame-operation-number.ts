/**
 * Die Nummer eines Rahmeneinsatzes: Jahr des Dienstes und laufende Nummer im
 * Jahr, z. B. „2026-014“. Mit ihr sind „P 12“ und „E 3“ eindeutig. Übungen
 * zählen in einer eigenen Reihe mit „T-“ davor: „T-2026-003“.
 */
export function frameOperationNumber(
  year: number,
  number: number,
  exercise = false,
): string {
  return `${exercise ? "T-" : ""}${year}-${String(number).padStart(3, "0")}`;
}

/** „2026-014 / P 12“: ein Patientenprotokoll oder Einsatz über alle Rahmeneinsätze. */
export function withFrameOperationNumber(
  frameOperationNumber: string,
  label: string,
): string {
  return `${frameOperationNumber} / ${label}`;
}
