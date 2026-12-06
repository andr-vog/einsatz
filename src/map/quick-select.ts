import type { SymbolComposition } from "./composition";

export interface QuickSelectItem {
  id: string;
  label: string;
  composition: SymbolComposition;
}

/**
 * Fester Vorrat der Schnellauswahl: häufige, vorkonfigurierte Kompositionen
 * nach den BBK-Empfehlungen „Taktische Zeichen im Bevölkerungsschutz“ (2024),
 * Anhang F, soweit `@taktische-zeichen/core` sie zeichnen kann.
 * Die Feldfarbe folgt strikt der Organisation; die beiden RTW unterscheiden
 * sich allein darin (Hilfsorganisationen weiß / Feuerwehr rot). Fahrzeuge
 * tragen das Grundzeichen Sanität und ihre Kurzbezeichnung oben links (F.2),
 * damit sich RTW, KTW, NEF und GW-San auf der Karte unterscheiden lassen.
 */
export const QUICK_SELECT: QuickSelectItem[] = [
  {
    id: "sanitaetsstreife",
    label: "Sanitätsstreife",
    composition: {
      grundzeichen: "taktische-formation",
      einheit: "trupp",
      fachaufgabe: "rettungswesen",
      organisation: "hilfsorganisation",
    },
  },
  {
    // F.3.3; „UHS“ steht dort links über dem Kreis – die Bibliothek
    // beschriftet Stellen nicht, die Bezeichnung im Kasten nennt sie.
    id: "unfallhilfsstelle",
    label: "Unfallhilfsstelle",
    composition: {
      grundzeichen: "stelle",
      fachaufgabe: "rettungswesen",
      organisation: "hilfsorganisation",
    },
  },
  {
    id: "ktw",
    label: "KTW",
    composition: {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      kurzbezeichnung: "KTW",
      organisation: "hilfsorganisation",
    },
  },
  {
    id: "rtw-hilfsorganisation",
    label: "RTW (Hilfsorganisationen)",
    composition: {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      kurzbezeichnung: "RTW",
      organisation: "hilfsorganisation",
    },
  },
  {
    id: "rtw-feuerwehr",
    label: "RTW (Feuerwehr)",
    composition: {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      kurzbezeichnung: "RTW",
      organisation: "feuerwehr",
    },
  },
  {
    id: "nef",
    label: "NEF",
    composition: {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      kurzbezeichnung: "NEF",
      organisation: "hilfsorganisation",
    },
  },
  {
    id: "gw-san",
    label: "GW-San",
    composition: {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      kurzbezeichnung: "GW-San",
      organisation: "hilfsorganisation",
    },
  },
  {
    id: "bhp",
    label: "BHP",
    composition: {
      grundzeichen: "ortsfeste-stelle",
      fachaufgabe: "rettungswesen",
      symbol: "bett",
      organisation: "hilfsorganisation",
    },
  },
  {
    // F.3.11 Rettungsmittelhalteplatz
    id: "rmhp",
    label: "RMHP",
    composition: {
      grundzeichen: "stelle",
      symbol: "transport",
      organisation: "hilfsorganisation",
    },
  },
  {
    id: "bereitstellungsraum",
    label: "Bereitstellungsraum",
    composition: {
      grundzeichen: "ortsfeste-stelle",
      symbol: "sammeln",
      organisation: "hilfsorganisation",
    },
  },
  {
    // F.3.15 (Not-)Unterkunft
    id: "notunterkunft",
    label: "Notunterkunft",
    composition: {
      grundzeichen: "gebaeude",
      fachaufgabe: "unterbringung",
      organisation: "hilfsorganisation",
    },
  },
];
