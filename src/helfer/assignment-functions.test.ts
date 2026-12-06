import { describe, expect, it } from "vitest";
import {
  assignmentLine,
  countStrengths,
  DEFAULT_STRENGTH,
  FUNCTIONS_OF,
  functionLabel,
  isAssignmentFunction,
  isStrength,
  isTrupp,
} from "./assignment-functions";

describe("Funktionen der Einteilung", () => {
  it("offers the Funktionen of each Stelle with their usual Stärke", () => {
    expect(FUNCTIONS_OF.fahrzeug).toEqual(["fahrzeugfuehrer", "helfer"]);
    expect(FUNCTIONS_OF.uhs).toEqual(["uhs-leitung", "uhs-helfer"]);
    expect(DEFAULT_STRENGTH.einsatzleitung).toBe("F");
    expect(DEFAULT_STRENGTH["uhs-leitung"]).toBe("UF");
    expect(DEFAULT_STRENGTH.helfer).toBe("E");
  });

  it("calls the Fahrzeugführer of a Trupp Truppführer", () => {
    expect(functionLabel("fahrzeugfuehrer")).toBe("Fahrzeugführer");
    expect(functionLabel("fahrzeugfuehrer", { trupp: true })).toBe(
      "Truppführer",
    );
    expect(functionLabel("uhs-helfer", { trupp: true })).toBe("UHS-Helfer");
    expect(isTrupp("sanitätstrupp")).toBe(true);
    expect(isTrupp("RTW")).toBe(false);
  });

  it("recognises Funktionen and Stärken", () => {
    expect(isAssignmentFunction("raumleitung")).toBe(true);
    expect(isAssignmentFunction("toString")).toBe(false);
    expect(isStrength("UF")).toBe(true);
    expect(isStrength("X")).toBe(false);
  });

  it("counts Stärken like a Besatzung", () => {
    expect(countStrengths(["UF", "E", "E"])).toEqual({
      leaders: 0,
      subLeaders: 1,
      crew: 2,
    });
  });

  it("writes an eingeteilte person in one line", () => {
    expect(
      assignmentLine(
        {
          displayName: "Lea Lang (STM)",
          function: "fahrzeugfuehrer",
          strength: "UF",
        },
        { trupp: true },
      ),
    ).toBe("Lea Lang (STM) · Truppführer (UF)");
  });
});
