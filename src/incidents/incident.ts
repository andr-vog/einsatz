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
  /**
   * Ob ihm ein Fahrzeug zugewiesen ist (Farbe der Stecknadel); bleibt auch
   * auf Ansichtslinks, die keine Funkrufnamen bekommen.
   */
  assigned: boolean;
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
 * Der Meldezeitpunkt aus einer Uhrzeit „HH:MM“ im Formular, gelesen in
 * Europe/Berlin wie jede angezeigte Uhrzeit: heute, oder gestern, wenn die
 * Uhrzeit noch nicht erreicht ist (Meldung vor Mitternacht); ohne Uhrzeit
 * keiner (dann gilt die Anlagezeit).
 */
export function reportedAtFromTime(time: string, now: Date): string | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const today = berlinParts(now);
  let at = berlinInstant(today.year, today.month, today.day, match);
  if (at > now.getTime()) {
    at = berlinInstant(today.year, today.month, today.day - 1, match);
  }
  return new Date(at).toISOString();
}

const BERLIN = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Berlin",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});

/** Datum und Uhrzeit eines Zeitpunkts auf der Berliner Uhr. */
function berlinParts(date: Date) {
  const part = (type: string) =>
    Number(BERLIN.formatToParts(date).find((p) => p.type === type)?.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
  };
}

/**
 * Der Zeitpunkt, an dem die Berliner Uhr Tag und Uhrzeit zeigt: erst als
 * UTC angenommen, dann um den Abstand der Berliner Uhr berichtigt (zweimal,
 * damit es auch an den Tagen der Zeitumstellung stimmt).
 */
function berlinInstant(
  year: number,
  month: number,
  day: number,
  [, hour, minute]: RegExpExecArray,
): number {
  const wanted = Date.UTC(year, month - 1, day, Number(hour), Number(minute));
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const shown = berlinParts(new Date(at));
    const shownUtc = Date.UTC(
      shown.year,
      shown.month - 1,
      shown.day,
      shown.hour,
      shown.minute,
    );
    at += wanted - shownUtc;
  }
  return at;
}

/** Wo die Einsatzstelle liegt: neu an einer Position oder ein vorhandenes Kartenzeichen. */
export type IncidentSite =
  | { lat: number; lng: number }
  | { mapSymbolId: string };

/** Wie weit ein Treffer der Adresssuche höchstens von der Kartenmitte liegt. */
export const SITE_SEARCH_RADIUS_M = 25_000;

/**
 * Der Treffer der Adresssuche, an dem die Einsatzstelle entsteht: der erste
 * höchstens {@link SITE_SEARCH_RADIUS_M} von der Kartenmitte entfernt,
 * unverändert übernommen; weiter entfernte gelten als nicht gefunden.
 */
export function siteHitNear<T extends { lat: number; lng: number }>(
  hits: T[],
  centre: { lat: number; lng: number },
): T | null {
  return (
    hits.find((hit) => distanceMeters(hit, centre) <= SITE_SEARCH_RADIUS_M) ??
    null
  );
}

/** Abstand zweier Punkte auf der Erdkugel (Haversine), in Metern. */
function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
