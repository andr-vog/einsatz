import { describe, expect, it } from "vitest";
import { entryNumberLabel, marksFrameJournal } from "./entry-number";

const frame = { kind: "frame" as const, expandedAt: null };
const single = { kind: "single" as const, expandedAt: null };
const expanded = { kind: "frame" as const, expandedAt: new Date() };

describe("marksFrameJournal", () => {
  it("marks the Rahmen-ETB of an Einzeleinsatz and of one expanded from it", () => {
    expect(marksFrameJournal(single)).toBe(true);
    expect(marksFrameJournal(expanded)).toBe(true);
    expect(marksFrameJournal(frame)).toBe(false);
  });
});

describe("entryNumberLabel", () => {
  it("shows an entry of the Rahmen-ETB as „R 3“ where that ETB is marked", () => {
    expect(entryNumberLabel({ number: 3, incidentId: null }, single)).toBe(
      "R 3",
    );
    expect(entryNumberLabel({ number: 3, incidentId: null }, expanded)).toBe(
      "R 3",
    );
  });

  it("shows the number plain in the Rahmen-ETB of a Rahmeneinsatz", () => {
    expect(entryNumberLabel({ number: 3, incidentId: null }, frame)).toBe("3");
  });

  it("shows an entry of an Einsatz plain, whatever the Rahmeneinsatz", () => {
    for (const op of [frame, single, expanded]) {
      expect(entryNumberLabel({ number: 7, incidentId: "i1" }, op)).toBe("7");
    }
  });
});
