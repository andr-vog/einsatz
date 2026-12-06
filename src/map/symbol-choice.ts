import { grundzeichen, symbole } from "@taktische-zeichen/core";
import type { SymbolComposition } from "./composition";

const labelOf = (
  list: ReadonlyArray<{ id: string; label: string }>,
  id: string | undefined,
) => (id ? list.find((x) => x.id === id)?.label : undefined);

/**
 * Wie ein Kartenzeichen in einer Auswahl heißt: seine Bezeichnung, oder ohne
 * eine die Kurzbezeichnung oder Art des Zeichens und die ungefähre Lage, damit sich mehrere
 * unbeschriftete unterscheiden lassen.
 */
export function symbolChoiceLabel(symbol: {
  composition: SymbolComposition;
  lat: number;
  lng: number;
}): string {
  const text = symbol.composition.text?.trim();
  if (text) return text;
  const kind =
    (symbol.composition.kurzbezeichnung?.trim() || undefined) ??
    labelOf(grundzeichen, symbol.composition.grundzeichen) ??
    labelOf(symbole, symbol.composition.symbol) ??
    "ohne taktisches Zeichen";
  return `Ohne Bezeichnung · ${kind} · ${symbol.lat.toFixed(4)}, ${symbol.lng.toFixed(4)}`;
}
