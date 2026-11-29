import { describe, expect, it } from "vitest";
import { vehicleSymbolComposition } from "./vehicle-symbol";

describe("vehicleSymbolComposition", () => {
  it("takes the vehicle's own sign and labels it with the Funkrufname", () => {
    expect(
      vehicleSymbolComposition({
        callSign: "RK 83/1",
        composition: {
          grundzeichen: "kraftfahrzeug-landgebunden",
          text: "alt",
        },
      }),
    ).toEqual({ grundzeichen: "kraftfahrzeug-landgebunden", text: "RK 83/1" });
  });

  it("gives a vehicle without sign in the Stammdaten a Kartenzeichen without sign", () => {
    expect(
      vehicleSymbolComposition({ callSign: "RK 85/1", composition: null }),
    ).toEqual({ text: "RK 85/1" });
  });
});
