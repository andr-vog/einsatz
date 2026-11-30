import type { JournalEntryView } from "./JournalEntry";

/**
 * Zeigt das ETB eines Einzeleinsatzes als eines: die Einträge des
 * Rahmen-ETB und des ETB seines Einsatzes nach der Zeit, fortlaufend
 * nummeriert. Gespeichert bleiben sie mit ihren eigenen Nummern in ihren
 * beiden ETBs; neue Einträge kommen immer zuletzt, die Anzeigenummern
 * bleiben deshalb stehen.
 */
export function mergeJournals(
  frame: JournalEntryView[],
  incident: JournalEntryView[],
): JournalEntryView[] {
  return [...frame, ...incident]
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) =>
        Date.parse(a.entry.createdAt) - Date.parse(b.entry.createdAt) ||
        a.index - b.index,
    )
    .map(({ entry }, position) => ({ ...entry, number: position + 1 }));
}
