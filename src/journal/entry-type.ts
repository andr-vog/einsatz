/** Was einen ETB-Eintrag geschrieben hat: ein Mensch oder ein Anlass. */
export type JournalEntryType =
  | "manuell"
  | "rahmeneinsatz-eröffnet"
  | "rahmeneinsatz-geschlossen"
  | "rahmeneinsatz-erweitert"
  | "einsatz-eröffnet"
  | "einsatz-abgeschlossen"
  | "einsatz-wieder-geöffnet"
  | "stelle-angelegt"
  | "stelle-umbenannt"
  | "stärkemeldung"
  | "gesamtstärke-gemeldet"
  | "fahrzeug-eingesetzt"
  | "fahrzeug-herausgelöst"
  | "fahrzeugstatus"
  | "sprechwunsch"
  | "sprechwunsch-quittiert"
  | "besatzung-geändert"
  | "fahrzeug-angenommen"
  | "fahrzeug-abgegangen"
  | "patient-aufgenommen"
  | "patient-übergeben";

/**
 * Automatische Einträge lassen sich im ETB ausblenden. Eröffnung, Abschluss
 * und Wiedereröffnung eines Einsatzes zählen nicht dazu: Sie sind seine
 * einzige Spur im ETB des Rahmeneinsatzes.
 */
export function isAutomaticEntry(type: JournalEntryType): boolean {
  return (
    type === "rahmeneinsatz-eröffnet" ||
    type === "rahmeneinsatz-geschlossen" ||
    type === "stelle-angelegt"
  );
}

/** Im ETB lassen sich nur manuelle Einträge korrigieren. */
export function canCorrectEntry(type: JournalEntryType): boolean {
  return type === "manuell";
}

/** Im ETB lassen sich manuelle Einträge und gemeldete Gesamtstärken annullieren. */
export function canAnnulEntry(type: JournalEntryType): boolean {
  return type === "manuell" || type === "gesamtstärke-gemeldet";
}
