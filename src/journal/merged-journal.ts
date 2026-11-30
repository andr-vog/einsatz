import type { JournalEntryView } from "./JournalEntry";

/**
 * Zeigt das ETB eines Einzeleinsatzes als eines: die Einträge des
 * Rahmen-ETB und des ETB seines Einsatzes nach der Zeit. Jeder behält die
 * Nummer, die er zeigt (`numberLabel`, siehe `entryNumberLabel`); `number`
 * zählt die Einträge in der gezeigten Reihenfolge durch, damit neue als neu
 * zählen; neue kommen immer zuletzt.
 */
export function mergeJournals(
  frame: JournalEntryView[],
  incident: JournalEntryView[],
): JournalEntryView[] {
  return [...frame, ...incident]
    .map((entry, index) => ({
      // Die angezeigte Nummer bleibt, auch wenn `number` gleich durchzählt.
      entry: {
        ...entry,
        numberLabel: entry.numberLabel ?? String(entry.number),
      },
      index,
    }))
    .sort(
      (a, b) =>
        Date.parse(a.entry.createdAt) - Date.parse(b.entry.createdAt) ||
        a.index - b.index,
    )
    .map(({ entry }, position) => ({ ...entry, number: position + 1 }));
}
