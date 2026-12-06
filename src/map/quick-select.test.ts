import { describe, expect, it } from "vitest";
import { QUICK_SELECT } from "./quick-select";
import { renderSymbolDataUrl } from "./tactical-symbol";

describe("QUICK_SELECT palette", () => {
  it("offers the fixed set of common symbols", () => {
    const labels = QUICK_SELECT.map((i) => i.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Sanitätsstreife",
        "Unfallhilfsstelle",
        "KTW",
        "RTW (Hilfsorganisationen)",
        "RTW (Feuerwehr)",
        "NEF",
        "GW-San",
        "BHP",
        "RMHP",
        "Bereitstellungsraum",
        "Notunterkunft",
      ]),
    );
    expect(QUICK_SELECT).toHaveLength(11);
  });

  it("ends with the Notunterkunft", () => {
    expect(QUICK_SELECT.at(-1)).toEqual({
      id: "notunterkunft",
      label: "Notunterkunft",
      composition: {
        grundzeichen: "gebaeude",
        fachaufgabe: "unterbringung",
        organisation: "hilfsorganisation",
      },
    });
  });

  it("distinguishes the two RTW only by organisation (field colour)", () => {
    const weiss = QUICK_SELECT.find(
      (i) => i.label === "RTW (Hilfsorganisationen)",
    );
    const rot = QUICK_SELECT.find((i) => i.label === "RTW (Feuerwehr)");
    expect(weiss?.composition.organisation).toBe("hilfsorganisation");
    expect(rot?.composition.organisation).toBe("feuerwehr");
  });

  it("names the vehicles by their Kurzbezeichnung in the sign (BBK 2024, F.2)", () => {
    const kurz = (id: string) =>
      QUICK_SELECT.find((i) => i.id === id)?.composition.kurzbezeichnung;
    expect(kurz("ktw")).toBe("KTW");
    expect(kurz("rtw-hilfsorganisation")).toBe("RTW");
    expect(kurz("rtw-feuerwehr")).toBe("RTW");
    expect(kurz("nef")).toBe("NEF");
    expect(kurz("gw-san")).toBe("GW-San");
  });

  it("composes the signs as the BBK recommendations of 2024 show them (Anhang F)", () => {
    const of = (id: string) =>
      QUICK_SELECT.find((i) => i.id === id)?.composition;
    // F.2.1–F.2.8: Fahrzeug mit dem Grundzeichen Sanität und Kurzbezeichnung,
    // ohne Größenordnung.
    for (const id of ["ktw", "rtw-hilfsorganisation", "nef", "gw-san"]) {
      expect(of(id)).toMatchObject({
        grundzeichen: "kraftfahrzeug-landgebunden",
        fachaufgabe: "rettungswesen",
      });
      expect(of(id)?.einheit).toBeUndefined();
      expect(of(id)?.symbol).toBeUndefined();
    }
    // F.3.3: Unfallhilfsstelle als Stelle, ohne Dach (das steht für ortsgebunden).
    expect(of("unfallhilfsstelle")?.grundzeichen).toBe("stelle");
    // F.3.11: Rettungsmittelhalteplatz – Stelle mit Patiententransport.
    expect(of("rmhp")).toEqual({
      grundzeichen: "stelle",
      symbol: "transport",
      organisation: "hilfsorganisation",
    });
    // F.3.15: (Not-)Unterkunft als Gebäude.
    expect(of("notunterkunft")?.grundzeichen).toBe("gebaeude");
  });

  it("does not stack a Kurzbezeichnung on top of a symbol", () => {
    for (const item of QUICK_SELECT) {
      if (item.composition.kurzbezeichnung)
        expect(item.composition.symbol).toBeUndefined();
    }
  });

  it("has unique ids and every item renders to a data URI", () => {
    const ids = QUICK_SELECT.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of QUICK_SELECT) {
      expect(renderSymbolDataUrl(item.composition)).toMatch(
        /^data:image\/svg\+xml/,
      );
    }
  });
});
