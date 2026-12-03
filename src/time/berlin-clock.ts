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
export function berlinParts(date: Date) {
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
export function berlinInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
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

const SHORT = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** Kurz wie im ETB: „03.12.26, 19:12“. */
export const formatBerlinShort = (date: Date | string): string =>
  SHORT.format(new Date(date));
