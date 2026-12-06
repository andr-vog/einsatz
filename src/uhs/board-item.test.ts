import { describe, expect, it } from "vitest";
import { toAnnouncedItem, toBoardItem } from "./board-item";

describe("toBoardItem", () => {
  it("labels the kind and sends times as ISO text", () => {
    expect(
      toBoardItem({
        id: "r1",
        number: 12,
        kind: "patientenprotokoll",
        inUhsSince: new Date("2026-12-06T10:00:00Z"),
        inSectionSince: null,
        sectionId: null,
      }),
    ).toEqual({
      id: "r1",
      number: 12,
      kindLabel: "Patientenprotokoll",
      inUhsSince: "2026-12-06T10:00:00.000Z",
      inSectionSince: null,
      sectionId: null,
    });
  });
});

describe("toAnnouncedItem", () => {
  it("labels the kind and sends times as ISO text", () => {
    expect(
      toAnnouncedItem({
        recordId: "r1",
        number: 12,
        kind: "einfaches-ereignis",
        stationId: "uhs-1",
        source: "RTW 1",
        announcedAt: new Date("2026-12-06T10:00:00Z"),
        expectedAt: null,
      }),
    ).toEqual({
      id: "r1",
      number: 12,
      kindLabel: "Einfaches Ereignis",
      source: "RTW 1",
      announcedAt: "2026-12-06T10:00:00.000Z",
      expectedAt: null,
    });
  });
});
