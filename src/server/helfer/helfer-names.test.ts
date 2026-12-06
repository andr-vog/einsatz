import { describe, expect, it } from "vitest";
import { helferDisplayName, helferUsername } from "./helfer-names";

describe("helferUsername", () => {
  it("joins Kürzel, Vorname and Nachname", () => {
    expect(helferUsername("STM", "Vico", "Vogelgesang")).toBe(
      "STMVicoVogelgesang",
    );
    expect(helferUsername("GRO", "Stefan", "Koch")).toBe("GROStefanKoch");
  });

  it("writes umlauts and ß out and drops hyphens, spaces and apostrophes", () => {
    expect(helferUsername("STM", "anna-lena", "Müller-Lüdenscheidt")).toBe(
      "STMAnnaLenaMuellerLuedenscheidt",
    );
    expect(helferUsername("MAN", "Jörg", "Strauß")).toBe("MANJoergStrauss");
    expect(helferUsername("MAN", "Jean Luc", "d'Artagnan")).toBe(
      "MANJeanLucDArtagnan",
    );
  });

  it("drops accents", () => {
    expect(helferUsername("GRO", "Renée", "Çelik")).toBe("GROReneeCelik");
  });

  it("refuses a name with nothing left to write", () => {
    expect(() => helferUsername("STM", "--", "Koch")).toThrow(
      "Vorname und Nachname brauchen Buchstaben.",
    );
  });
});

describe("helferDisplayName", () => {
  it("names the person with the Kürzel of the Gliederung", () => {
    expect(
      helferDisplayName({
        firstName: "Stefan",
        lastName: "Koch",
        abbreviation: "GRO",
      }),
    ).toBe("Stefan Koch (GRO)");
  });

  it("leaves the Kürzel out when there is none", () => {
    expect(
      helferDisplayName({
        firstName: "Andreas",
        lastName: "Vogt",
        abbreviation: null,
      }),
    ).toBe("Andreas Vogt");
  });
});
