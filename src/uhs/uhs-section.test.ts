import { describe, expect, it } from "vitest";
import {
  formatStay,
  freePlaces,
  isFull,
  isUhsSectionColor,
  occupancyLabel,
  patientsLabel,
  uhsSectionsLine,
  uhsSummary,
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

const view = {
  patients: 7,
  entrance: 1,
  sections: [
    { name: "Sichtung", count: 2, places: null },
    { name: "Liegend", count: 3, places: 4 },
    { name: "Sitzend", count: 1, places: 3 },
  ],
};

describe("UHS im Lagebild", () => {
  it("counts patients in words", () => {
    expect(patientsLabel(0)).toBe("keine Patienten");
    expect(patientsLabel(1)).toBe("1 Patient");
    expect(patientsLabel(7)).toBe("7 Patienten");
  });

  it("sums free places only of sections with places", () => {
    expect(freePlaces(view)).toBe(3);
    expect(freePlaces({ ...view, sections: [view.sections[0]] })).toBeNull();
    expect(
      freePlaces({ ...view, sections: [{ name: "X", count: 5, places: 4 }] }),
    ).toBe(0);
  });

  it("summarises a UHS for the map and lists its sections", () => {
    expect(uhsSummary(view)).toBe("7 Patienten · 3 Plätze frei");
    expect(uhsSummary({ ...view, sections: [] })).toBe("7 Patienten");
    expect(uhsSummary({ ...view, announced: 2 })).toBe(
      "7 Patienten · 2 angekündigt · 3 Plätze frei",
    );
    expect(uhsSectionsLine(view)).toBe(
      "Eingang 1 · Sichtung 2 · Liegend 3/4 · Sitzend 1/3",
    );
    expect(uhsSectionsLine({ ...view, entrance: 0 })).toBe(
      "Sichtung 2 · Liegend 3/4 · Sitzend 1/3",
    );
  });
});
