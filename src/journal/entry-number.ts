import type { FrameOperationKind } from "@/server/frame-operations/frame-operations";

/** Was die Nummern im ETB eines Rahmeneinsatzes bestimmt. */
export interface JournalNumbering {
  kind: FrameOperationKind;
  /** Wann er aus einem Einzeleinsatz erweitert wurde; sonst null. */
  expandedAt: Date | null;
}

/**
 * Ob das Rahmen-ETB seine Nummern als „R 3“ zeigt: im Einzeleinsatz, damit
 * sie sich im gemeinsamen ETB nicht mit denen von E 1 verwechseln lassen,
 * und nach dem Erweitern weiter, damit keine angezeigte Nummer sich ändert.
 */
export function marksFrameJournal(numbering: JournalNumbering): boolean {
  return numbering.kind === "single" || numbering.expandedAt !== null;
}

/**
 * Die Nummer, die ein Eintrag zeigt – in der Lageansicht und in jedem
 * Export: im Rahmen-ETB mit „R“, wo es gekennzeichnet ist
 * ({@link marksFrameJournal}), sonst die gespeicherte Nummer.
 */
export function entryNumberLabel(
  entry: { number: number; incidentId: string | null },
  numbering: JournalNumbering,
): string {
  return entry.incidentId === null && marksFrameJournal(numbering)
    ? `R ${entry.number}`
    : String(entry.number);
}
