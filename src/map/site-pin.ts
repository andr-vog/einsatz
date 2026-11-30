import type { SymbolIncident } from "@/incidents/incident";

/**
 * Wie weit der Einsatz an einer selbst angelegten Einsatzstelle ist: ohne
 * zugewiesene Fahrzeuge unerledigt, mit laufend, danach abgeschlossen.
 */
export type SitePinState = "unerledigt" | "laufend" | "abgeschlossen";

export function sitePinState(
  incident: Pick<SymbolIncident, "closed" | "assigned">,
): SitePinState {
  if (incident.closed) return "abgeschlossen";
  return incident.assigned ? "laufend" : "unerledigt";
}

/**
 * Die Farbe der Stecknadel. Bewusst keine Farbe aus der FMS-Statuslogik
 * (`live-dot.css`): das Rot ist dunkler als das Rot von Sprechwunsch und
 * „veraltet“, das Dunkelblau dunkler als das Blau von Status 7/8, das Grau
 * dunkler als das Grau von Status 6 und vom Live-Punkt „ohne Tracker“.
 */
export const SITE_PIN_COLOR: Record<SitePinState, string> = {
  unerledigt: "#a51d1d",
  laufend: "#1b2f7a",
  abgeschlossen: "#5c636a",
};

/** In Liste und Legende. */
export const SITE_PIN_TEXT: Record<SitePinState, string> = {
  unerledigt: "unerledigt",
  laufend: "laufend",
  abgeschlossen: "abgeschlossen",
};

export const SITE_PIN_STATES: SitePinState[] = [
  "unerledigt",
  "laufend",
  "abgeschlossen",
];

/**
 * Die Stecknadel in Pixeln, unabhängig vom Zoom. Die Spitze liegt unten in
 * der Mitte genau auf der Position, der Kopf (Mitte bei y = 11) trägt den
 * Kasten mit der Bezeichnung rechts daneben.
 */
export const SITE_PIN_SIZE = { width: 22, height: 32, headY: 11 } as const;

/** Die Stecknadel als SVG-data:-URI, wie die taktischen Zeichen. */
export function sitePinDataUrl(state: SitePinState): string {
  const { width, height } = SITE_PIN_SIZE;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><path d="M11 31.2 C8.6 24.6 1 19 1 11 A10 10 0 1 1 21 11 C21 19 13.4 24.6 11 31.2 Z" fill="${SITE_PIN_COLOR[state]}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/><circle cx="11" cy="11" r="3.6" fill="#fff"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
