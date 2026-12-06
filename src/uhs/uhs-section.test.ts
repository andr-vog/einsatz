import { describe, expect, it } from "vitest";
import {
  formatStay,
  isFull,
  isUhsSectionColor,
  occupancyLabel,
} from "./uhs-section";

describe("occupancyLabel", () => {
  it("zeigt belegt/Plätze, ohne Plätze nur die Zahl", () => {
    expect(occupancyLabel(3, 4)).toBe("3/4");
    expect(occupancyLabel(3, null)).toBe("3");
  });
});

describe("isFull", () => {
  it("ist voll ab der Zahl der Plätze, ohne Plätze nie", () => {
    expect(isFull(3, 4)).toBe(false);
    expect(isFull(4, 4)).toBe(true);
    expect(isFull(5, 4)).toBe(true);
    expect(isFull(50, null)).toBe(false);
  });
});

describe("isUhsSectionColor", () => {
  it("kennt nur die festen Farben", () => {
    expect(isUhsSectionColor("red")).toBe(true);
    expect(isUhsSectionColor("pink")).toBe(false);
    expect(isUhsSectionColor(1)).toBe(false);
  });
});

describe("formatStay", () => {
  it("zeigt Minuten, ab einer Stunde Stunden und Minuten", () => {
    expect(formatStay(-5)).toBe("0 min");
    expect(formatStay(42 * 60_000 + 59_000)).toBe("42 min");
    expect(formatStay(65 * 60_000)).toBe("1 h 05 min");
  });
});
