import {
  erzeugeTaktischesZeichen,
  type Image,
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
 * Maßstab der Zeichen auf der Karte (Pixel je Einheit der Bibliothek). Ein
 * gemeinsamer Maßstab statt eines festen Kastens: Ein Fahrzeug ist breiter als
 * eine Stelle, die Felder der Zeichen sind gleich hoch, und die Kurzbezeichnung
 * bleibt bei allen gleich groß.
 */
export const MAP_SYMBOL_SCALE = 0.8;

/**
 * Der einzige Ort, der `@taktische-zeichen/core` aufruft. Die Bezeichnung
 * (`text`) wird bewusst NICHT ins SVG gezeichnet – sie wäre lang und kaum
 * lesbar; sie steht im Kasten unter dem Marker. Die Kurzbezeichnung steht nach
 * BBK 2024 (6.1, Feld A) linksbündig oben im Zeichen – bei der Bibliothek
 * `name` –, die Organisation rechtsbündig unten (Feld B).
 */
function render(composition: SymbolComposition): Image | null {
  if (!hasTacticalSign(composition)) return null;
  const {
    text: _bezeichnung,
    kurzbezeichnung,
    organisationsname,
    ...axes
  } = composition;
  return erzeugeTaktischesZeichen({
    ...(axes as TaktischesZeichen),
    name: kurzbezeichnung?.trim() || undefined,
    organisationName: organisationsname?.trim() || undefined,
  });
}

/**
 * Erzeugt aus einer Zeichen-Komposition ein SVG als data:-URI (für Vorschau
 * und Listen), oder `null` ohne taktisches Zeichen.
 */
export function renderSymbolDataUrl(
  composition: SymbolComposition,
): string | null {
  return render(composition)?.dataUrl ?? null;
}

/** Das Zeichen für die Karte: SVG und seine Größe in Pixeln. */
export function renderMapSymbol(
  composition: SymbolComposition,
): { iconUrl: string; iconSize: [number, number] } | null {
  const image = render(composition);
  if (!image) return null;
  const [width, height] = image.size;
  return {
    iconUrl: image.dataUrl,
    iconSize: [width * MAP_SYMBOL_SCALE, height * MAP_SYMBOL_SCALE],
  };
}
