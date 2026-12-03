/** Ein Ansichtslink gilt höchstens 7 Tage (Spezifikation 03). */
export const MAX_VIEW_LINK_HOURS = 7 * 24;

/** Die Gültigkeiten zur Auswahl beim Erzeugen, längste zuerst (Vorgabe). */
export const VIEW_LINK_DURATIONS: { hours: number; label: string }[] = [
  { hours: MAX_VIEW_LINK_HOURS, label: "7 Tage (bis Einsatzende)" },
  { hours: 24, label: "24 Stunden" },
  { hours: 12, label: "12 Stunden" },
  { hours: 4, label: "4 Stunden" },
];

export type ViewLinkState = "gültig" | "abgelaufen" | "widerrufen";

/** Ob ein Ansichtslink zu `now` noch gilt; widerrufen geht vor abgelaufen. */
export function viewLinkState(
  link: { expiresAt: Date | string; revokedAt: Date | string | null },
  now: Date = new Date(),
): ViewLinkState {
  if (link.revokedAt) return "widerrufen";
  return new Date(link.expiresAt).getTime() > now.getTime()
    ? "gültig"
    : "abgelaufen";
}
