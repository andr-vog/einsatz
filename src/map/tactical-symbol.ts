import {
  erzeugeTaktischesZeichen,
  type TaktischesZeichen,
} from "@taktische-zeichen/core";
import type { SymbolComposition } from "./composition";

/**
 * Ob die Komposition ein taktisches Zeichen ergibt: Dafür braucht es ein
 * Grundzeichen oder ein Symbol. Ein Kartenzeichen ohne steht nur mit seiner
 * Bezeichnung als Kasten auf der Karte.
 */
export function hasTacticalSign(composition: SymbolComposition): boolean {
  return Boolean(composition.grundzeichen || composition.symbol);
}

/**
 * Erzeugt aus einer Zeichen-Komposition ein DV-102-SVG als data:-URI (für den
 * Karten-Marker), oder `null` ohne taktisches Zeichen. Dünne Hülle um
 * `@taktische-zeichen/core` – der einzige Ort, der die Bibliothek aufruft.
 */
export function renderSymbolDataUrl(
  composition: SymbolComposition,
): string | null {
  if (!hasTacticalSign(composition)) return null;
  // Die Bezeichnung (text) wird bewusst NICHT ins SVG gezeichnet – sie stünde im
  // Symbol und wäre kaum lesbar. Sie steht im Kasten unter dem Marker.
  const { text: _text, ...rest } = composition;
  return erzeugeTaktischesZeichen(rest as TaktischesZeichen).dataUrl;
}
