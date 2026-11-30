import { describe, expect, it } from "vitest";
import { entry } from "./JournalEntry.fixtures";
import { mergeJournals } from "./merged-journal";

describe("mergeJournals", () => {
  it("shows two ETBs as one, by time, numbered through", () => {
    const frame = [
      entry({
        id: "f1",
        number: 1,
        createdAt: "2026-11-30T10:00:00.000Z",
        text: "Einsatz eröffnet",
      }),
      entry({
        id: "f2",
        number: 2,
        createdAt: "2026-11-30T10:05:00.000Z",
        text: "RK 83/1 eingesetzt",
      }),
    ];
    const incident = [
      entry({
        id: "i1",
        number: 1,
        createdAt: "2026-11-30T10:00:01.000Z",
        text: "Rauch sichtbar",
      }),
      entry({
        id: "i2",
        number: 2,
        createdAt: "2026-11-30T10:07:00.000Z",
        text: "Feuer aus",
      }),
    ];

    expect(mergeJournals(frame, incident).map((e) => [e.number, e.id])).toEqual(
      [
        [1, "f1"],
        [2, "i1"],
        [3, "f2"],
        [4, "i2"],
      ],
    );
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
