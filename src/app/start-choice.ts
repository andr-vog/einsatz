/**
 * Wo die App in einem Browser-Tab beginnt (Andreas, 2026-12-06): auf dem PC
 * auf der Lageführung, die Lagekarte daneben im zweiten Fenster; auf dem
 * Handy auf der Lagekarte. Die Wahl fällt einmal je Tab; danach führt der
 * Link „Lagekarte“ auch am PC auf die Karte.
 */

const STORAGE_KEY = "einsatz:startGewaehlt";
const DESKTOP_QUERY = "(min-width: 48em)";

/** Hält fest, dass dieser Tab seinen Start hinter sich hat. */
export function markStartChosen(): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // Speicher nicht verfügbar: dann bleibt es beim Start auf der Karte.
  }
}

/**
 * Ob ein Tab, der auf der Lagekarte beginnt, zur Lageführung wechselt: nur
 * am PC (mindestens 48 em breit) und nur beim ersten Mal. Hält die Wahl
 * zugleich fest.
 */
export function startsOnLagefuehrung(): boolean {
  let chosen = true;
  try {
    chosen = sessionStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
  markStartChosen();
  return !chosen && window.matchMedia(DESKTOP_QUERY).matches;
}
