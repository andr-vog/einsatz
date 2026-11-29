/** Kurzform eines Einsatzes auf der Lagekarte und in Listen: „E 3“. */
export const incidentLabel = (number: number) => `E ${number}`;

/** Langform eines Einsatzes in Texten und im ETB: „Einsatz 3“. */
export const incidentName = (number: number) => `Einsatz ${number}`;

/**
 * Der Einsatz an einem Kartenzeichen (seiner Einsatzstelle), wie die Karte
 * ihn zeigt. Ansichtslinks bekommen weder Bezeichnung noch Fahrzeuge.
 */
export interface SymbolIncident {
  number: number;
  /** Ohne (null) auf der Karte eines Ansichtslinks. */
  title: string | null;
  /** Funkrufnamen der zugewiesenen Fahrzeuge; leer auf Ansichtslinks. */
  callSigns: string[];
  closed: boolean;
  /** Ob der Einsatz das Kartenzeichen als Einsatzstelle selbst angelegt hat. */
  ownsSite: boolean;
}

/**
 * Die Bezeichnung eines Kartenzeichens mit seinem Einsatz: an der eigenen
 * Einsatzstelle „E 3 Bezeichnung“, an einem anderen Kartenzeichen dahinter
 * („UHSt 3 · E 3 …“); ohne Titel (Ansichtslink) nur „E 3“.
 */
export function incidentSymbolLabel(
  text: string | undefined,
  incident: SymbolIncident | null | undefined,
): string | undefined {
  if (!incident) return text;
  const label = incidentLabel(incident.number);
  const tag = incident.title ? `${label} ${incident.title}` : label;
  return text && text !== label ? `${text} · ${tag}` : tag;
}

/** Die zweite Zeile am Kartenzeichen: die Fahrzeuge des Einsatzes. */
export function incidentSymbolDetail(
  incident: SymbolIncident | null | undefined,
): string | undefined {
  return incident?.callSigns.length ? incident.callSigns.join(", ") : undefined;
}

/**
 * Ohne „Abgeschlossene zeigen“ verschwindet die eigene Einsatzstelle eines
 * abgeschlossenen Einsatzes von der Karte, an einem anderen Kartenzeichen
 * nur dessen Hinweis auf ihn.
 */
export function withClosedIncidents<
  T extends { incident?: SymbolIncident | null },
>(symbols: T[], showClosed: boolean): T[] {
  if (showClosed) return symbols;
  return symbols
    .filter((s) => !(s.incident?.closed && s.incident.ownsSite))
    .map((s) => (s.incident?.closed ? { ...s, incident: null } : s));
}

/**
 * Was ein Ansichtslink von einem Einsatz erfährt: nur seine Nummer, und nur
 * solange er offen ist.
 */
export function forViewLink(
  incident: SymbolIncident | null | undefined,
): SymbolIncident | null {
  if (!incident || incident.closed) return null;
  return { ...incident, title: null, callSigns: [] };
}

/**
 * Der Meldezeitpunkt aus einer Uhrzeit „HH:MM“ im Formular: heute, oder
 * gestern, wenn die Uhrzeit noch nicht erreicht ist (Meldung vor
 * Mitternacht); ohne Uhrzeit keiner (dann gilt die Anlagezeit).
 */
export function reportedAtFromTime(time: string, now: Date): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const at = new Date(now);
  at.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (at.getTime() > now.getTime()) at.setDate(at.getDate() - 1);
  return at.toISOString();
}

/** Wo die Einsatzstelle liegt: neu an einer Position oder ein vorhandenes Kartenzeichen. */
export type IncidentSite =
  | { lat: number; lng: number }
  | { mapSymbolId: string };
