import { describe, expect, it } from "vitest";
import {
  hasTacticalSign,
  MAP_SYMBOL_SCALE,
  renderMapSymbol,
  renderSymbolDataUrl,
} from "./tactical-symbol";

/** Der Klartext des SVG, ohne die eingebettete Schrift. */
const svgOf = (dataUrl: string | null) =>
  Buffer.from(dataUrl?.split(",")[1] ?? "", "base64")
    .toString()
    .replace(/<style[\s\S]*<\/style>/, "");

describe("renderSymbolDataUrl", () => {
  it("renders a composition to an SVG data URI", () => {
    const url = renderSymbolDataUrl({
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      organisation: "hilfsorganisation",
    });
    expect(url).toMatch(/^data:image\/svg\+xml/);
    expect(url?.length).toBeGreaterThan(20);
  });

  it("renders nothing for a Kartenzeichen without tactical sign", () => {
    for (const composition of [
      {},
      { text: "Zugtrupp" },
      { organisation: "hilfsorganisation", fachaufgabe: "rettungswesen" },
    ]) {
      expect(hasTacticalSign(composition)).toBe(false);
      expect(renderSymbolDataUrl(composition)).toBeNull();
    }
    expect(hasTacticalSign({ symbol: "transport" })).toBe(true);
    expect(renderSymbolDataUrl({ symbol: "transport" })).toMatch(
      /^data:image\/svg\+xml/,
    );
  });

  it("does not bake the Bezeichnung (text) into the SVG", () => {
    const base = {
      grundzeichen: "kraftfahrzeug-landgebunden",
      organisation: "hilfsorganisation",
    } as const;
    const ohne = renderSymbolDataUrl(base);
    const mit = renderSymbolDataUrl({ ...base, text: "83/1" });
    expect(mit).toBe(ohne);
  });

  it("draws the Kurzbezeichnung inside the sign", () => {
    const base = {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      organisation: "hilfsorganisation",
    } as const;
    const ohne = renderSymbolDataUrl(base);
    const rtw = renderSymbolDataUrl({ ...base, kurzbezeichnung: "RTW" });
    const ktw = renderSymbolDataUrl({ ...base, kurzbezeichnung: "KTW" });
    expect(rtw).not.toBe(ohne);
    expect(rtw).not.toBe(ktw);
    expect(svgOf(rtw)).toContain("RTW");
  });

  it("puts the Kurzbezeichnung top left, not across the sign (BBK 2024, 6.1 Feld A)", () => {
    const svg = svgOf(
      renderSymbolDataUrl({
        grundzeichen: "kraftfahrzeug-landgebunden",
        fachaufgabe: "rettungswesen",
        kurzbezeichnung: "RTW",
      }),
    );
    // Linksbündig oben im Feld, klein: nicht über die ganze Breite gezogen.
    const placed =
      /translate\(([\d.]+),([\d.]+)\) scale\(([\d.]+)\)[\s\S]*?RTW/.exec(svg);
    expect(placed).not.toBeNull();
    const [x, y, scale] = placed!.slice(1).map(Number);
    expect(x).toBeLessThan(10);
    expect(y).toBeLessThan(15);
    expect(scale).toBeLessThan(0.5);
  });

  it("draws the Organisationsname at the sign", () => {
    const base = {
      grundzeichen: "kraftfahrzeug-landgebunden",
      organisation: "hilfsorganisation",
    } as const;
    const drk = renderSymbolDataUrl({ ...base, organisationsname: "DRK" });
    expect(drk).not.toBe(renderSymbolDataUrl(base));
    expect(svgOf(drk)).toContain("DRK");
  });

  it("ignores blank Kurzbezeichnung and Organisationsname", () => {
    const base = {
      grundzeichen: "kraftfahrzeug-landgebunden",
      organisation: "hilfsorganisation",
    } as const;
    expect(
      renderSymbolDataUrl({
        ...base,
        kurzbezeichnung: "  ",
        organisationsname: " ",
      }),
    ).toBe(renderSymbolDataUrl(base));
  });

  it("produces different output when only the organisation (field colour) differs", () => {
    const base = {
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
    } as const;
    const weiss = renderSymbolDataUrl({
      ...base,
      organisation: "hilfsorganisation",
    });
    const rot = renderSymbolDataUrl({ ...base, organisation: "feuerwehr" });
    expect(weiss).not.toBe(rot);
  });
});

describe("renderMapSymbol", () => {
  it("draws every sign at the same scale, so a vehicle is wider than a Stelle", () => {
    const fahrzeug = renderMapSymbol({
      grundzeichen: "kraftfahrzeug-landgebunden",
    });
    const stelle = renderMapSymbol({ grundzeichen: "stelle" });
    expect(fahrzeug?.iconSize).toEqual([
      75 * MAP_SYMBOL_SCALE,
      55 * MAP_SYMBOL_SCALE,
    ]);
    expect(stelle?.iconSize).toEqual([
      45 * MAP_SYMBOL_SCALE,
      45 * MAP_SYMBOL_SCALE,
    ]);
    expect(fahrzeug?.iconUrl).toBe(
      renderSymbolDataUrl({ grundzeichen: "kraftfahrzeug-landgebunden" }),
    );
  });

  it("renders nothing without tactical sign", () => {
    expect(renderMapSymbol({ text: "Zugtrupp" })).toBeNull();
  });
});
