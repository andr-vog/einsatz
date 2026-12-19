// Client-sicher: der Dialog vor „Dienst eröffnen“ und der Server teilen das.

/**
 * Was beim „Dienst eröffnen“ übernommen wird und was bleibt, wo es ist: IDs
 * aus `listStartConflicts` (Server).
 */
export interface StartDecisions {
  takeOver: string[];
  leave: string[];
  /**
   * Was der Dialog je Eintrag gezeigt hat ({@link conflictState}). Hat sich
   * bei etwas Übernommenem seither etwas geändert (Status, Einsatz,
   * Besatzung), öffnet sich nichts: Die Entscheidung beruhte auf einer
   * überholten Lage.
   */
  seen?: Record<string, string>;
}

export const START_CONFLICTS_CHANGED =
  "Die Lage im anderen Rahmeneinsatz hat sich inzwischen geändert. Bitte die Angaben prüfen und erneut entscheiden.";

/** Was der Dialog zu einem Eintrag zeigt, als Vergleichswert. */
export function conflictState(conflict: StartConflict): string {
  return [conflict.elsewhere, conflict.detail, ...(conflict.crew ?? [])].join(
    "\u0000",
  );
}

/**
 * Ein Fahrzeug oder eine Person der Vorbereitung, das bzw. die noch in einem
 * anderen laufenden Rahmeneinsatz steckt (Andreas, 09.12.2026). `id` ist
 * beim Fahrzeug das eingesetzte Fahrzeug der Vorbereitung, bei der Person
 * ihre Nutzer-ID.
 */
export interface StartConflict {
  id: string;
  kind: "fahrzeug" | "helfer";
  name: string;
  /** Der laufende Rahmeneinsatz, in dem es steckt. */
  elsewhere: string;
  /** „Status 3, Einsatz 1“ bzw. „Führung, Führungsassistenz“. */
  detail: string;
  /** Beim Fahrzeug: wer darauf eingeteilt ist und bei „übernehmen“ mitgeht. */
  crew?: string[];
}
