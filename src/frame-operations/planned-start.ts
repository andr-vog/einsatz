import { berlinInstant, berlinParts } from "@/time/berlin-clock";

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Der geplante Beginn aus dem Formular („2026-12-05T08:00“, wie ein
 * `datetime-local`-Feld ihn liefert), gelesen auf der Berliner Uhr; ohne
 * Angabe null, bei einer ungültigen undefined.
 */
export function plannedStartFromInput(value: string): Date | null | undefined {
  if (value.trim() === "") return null;
  const match = LOCAL_DATE_TIME.exec(value.trim());
  if (!match) return undefined;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return undefined;
  }
  return new Date(berlinInstant(year, month, day, hour, minute));
}

const FORMAT = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Der geplante Beginn, wie Übersicht und Kopfzeile ihn zeigen: „Sa., 05.12.2026, 08:00“. */
export const formatPlannedStart = (time: Date | string): string =>
  FORMAT.format(new Date(time));

/** Der geplante Beginn so, wie ihn das Formularfeld zeigt („2026-12-05T08:00“); ohne leer. */
export function plannedStartInputValue(time: Date | string | null): string {
  if (time === null) return "";
  const { year, month, day, hour, minute } = berlinParts(new Date(time));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}`;
}
