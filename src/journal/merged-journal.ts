import type { JournalEntryView } from "./JournalEntry";

/**
 * Zeigt das ETB eines Einzeleinsatzes als eines: die Einträge des
 * Rahmen-ETB und des ETB seines Einsatzes nach der Zeit. Jeder zeigt seine
 * gespeicherte Nummer, die des Rahmen-ETB als „R 3“ ({@link labelFrameJournal}),
 * die des Einsatzes ohne Zusatz; nach dem Erweitern bleiben sie so. `number`
 * zählt die Einträge in der gezeigten Reihenfolge durch, damit neue als neu
 * zählen; neue kommen immer zuletzt.
 */
export function mergeJournals(
  frame: JournalEntryView[],
  incident: JournalEntryView[],
): JournalEntryView[] {
  return [
    ...labelFrameJournal(frame),
    ...incident.map((entry) => ({
      ...entry,
      numberLabel: String(entry.number),
    })),
  ]
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        Date.parse(a.entry.createdAt) - Date.parse(b.entry.createdAt) ||
        a.index - b.index,
    )
    .map(({ entry }, position) => ({ ...entry, number: position + 1 }));
}

/**
 * Kennzeichnet die Nummern eines Rahmen-ETB mit „R“: im Einzeleinsatz und
 * in einem Rahmeneinsatz, der aus einem erweitert wurde, damit seine
 * Nummern sich nicht mit denen von E 1 verwechseln lassen.
 */
export function labelFrameJournal(
  entries: JournalEntryView[],
): JournalEntryView[] {
  return entries.map((entry) => ({
    ...entry,
    numberLabel: `R ${entry.number}`,
  }));
}
