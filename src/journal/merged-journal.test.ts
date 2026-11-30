import { describe, expect, it } from "vitest";
import { entry } from "./JournalEntry.fixtures";
import { labelFrameJournal, mergeJournals } from "./merged-journal";

describe("mergeJournals", () => {
  const frame = [
    entry({ id: "f1", number: 1, createdAt: "2026-11-30T10:00:00.000Z" }),
    entry({ id: "f2", number: 2, createdAt: "2026-11-30T10:05:00.000Z" }),
  ];
  const incident = [
    entry({ id: "i1", number: 1, createdAt: "2026-11-30T10:00:01.000Z" }),
    entry({ id: "i2", number: 2, createdAt: "2026-11-30T10:07:00.000Z" }),
  ];

  it("shows two ETBs as one, by time", () => {
    expect(mergeJournals(frame, incident).map((e) => e.id)).toEqual([
      "f1",
      "i1",
      "f2",
      "i2",
    ]);
  });

  it("shows the stored numbers: those of the Einsatz plain, those of the Rahmen-ETB as „R …“", () => {
    expect(mergeJournals(frame, incident).map((e) => e.numberLabel)).toEqual([
      "R 1",
      "1",
      "R 2",
      "2",
    ]);
  });

  it("counts the entries through for what is new, in the order shown", () => {
    expect(mergeJournals(frame, incident).map((e) => e.number)).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it("keeps the order of entries with the same time as written, the Rahmen-ETB first", () => {
    const at = "2026-11-30T10:00:00.000Z";
    expect(
      mergeJournals(
        [entry({ id: "f1", number: 1, createdAt: at })],
        [entry({ id: "i1", number: 1, createdAt: at })],
      ).map((e) => e.id),
    ).toEqual(["f1", "i1"]);
  });
});

describe("labelFrameJournal", () => {
  it("marks the numbers of a Rahmen-ETB with „R“", () => {
    expect(
      labelFrameJournal([entry({ number: 3 }), entry({ number: 4 })]).map(
        (e) => [e.number, e.numberLabel],
      ),
    ).toEqual([
      [3, "R 3"],
      [4, "R 4"],
    ]);
  });
});
