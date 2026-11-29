import { describe, expect, it } from "vitest";
import { vehicleSymbolComposition } from "./vehicle-symbol";

describe("vehicleSymbolComposition", () => {
  it("takes the vehicle's own sign and labels it with the Funkrufname", () => {
    expect(
      vehicleSymbolComposition({
        callSign: "RK 83/1",
        vehicleType: "RTW",
        composition: {
          grundzeichen: "kraftfahrzeug-landgebunden",
          text: "alt",
        },
      }),
    ).toEqual({ grundzeichen: "kraftfahrzeug-landgebunden", text: "RK 83/1" });
  });

  it("falls back to a sign by type", () => {
    const of = (vehicleType: string) =>
      vehicleSymbolComposition({
        callSign: "X",
        vehicleType,
        composition: null,
      });
    expect(of("KTW")).toMatchObject({ symbol: "transport", text: "X" });
    expect(of("RTW")).toEqual({
      grundzeichen: "kraftfahrzeug-landgebunden",
      fachaufgabe: "rettungswesen",
      organisation: "hilfsorganisation",
      text: "X",
    });
    expect(of("NEF")).toMatchObject({ fachaufgabe: "aerztliche-versorgung" });
    expect(of("GW-San")).toMatchObject({ einheit: "gruppe" });
    for (const type of ["ELW", "MTW", "sonstiges"]) {
      expect(of(type)).toEqual({
        grundzeichen: "kraftfahrzeug-landgebunden",
        organisation: "hilfsorganisation",
        text: "X",
      });
    }
  });
});
