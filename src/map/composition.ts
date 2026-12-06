/** Großzügige Obergrenze je Freitextfeld – nur gegen Missbrauch, nicht fachlich.
 *  Client-sicher hier, damit Formular-Eingabe und Server-Validierung dieselbe
 *  Grenze teilen. */
export const MAX_COMPOSITION_FIELD_LENGTH = 200;

/** Höchstlänge der Kurzbezeichnung im Zeichen: Längeres schrumpft im Feld bis
 *  zur Unlesbarkeit. Nur im Formular begrenzt, der Server prüft die Form. */
export const MAX_KURZBEZEICHNUNG_LENGTH = 8;

/** Die DV-102-Achsen, aus denen ein taktisches Zeichen erzeugt wird. */
export const COMPOSITION_AXES = [
  "grundzeichen",
  "organisation",
  "fachaufgabe",
  "einheit",
  "verwaltungsstufe",
  "funktion",
  "symbol",
  // Kurzbezeichnung im Feld des Zeichens (DV 102), z. B. „RTW“, „UHS“.
  "kurzbezeichnung",
  // Name der Organisation am Zeichen, z. B. „DRK“.
  "organisationsname",
  // Die Bezeichnung (Funkrufname o. Ä.) – steht im Kasten unter dem Zeichen.
  "text",
] as const;

export type SymbolComposition = Partial<
  Record<(typeof COMPOSITION_AXES)[number], string>
>;
