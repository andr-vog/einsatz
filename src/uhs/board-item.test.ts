import { describe, expect, it } from "vitest";
import { toAnnouncedItem, toBoardItem, toHandedItem } from "./board-item";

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
      label: "P 12",
      detail: "Einfaches Ereignis",
      source: "RTW 1",
      announcedAt: "2026-12-06T10:00:00.000Z",
      expectedAt: null,
      incident: false,
    });
  });
});

describe("toHandedItem", () => {
  it("shows the Einsatz with its vehicles, or the Einsatzleitung without", () => {
    const handed = {
      id: "i3",
      label: "E 3",
      title: "Läufer km 23",
      stationId: "uhs-1",
      vehicles: "RTW 1, KTW 2",
      handedAt: new Date("2026-12-06T10:00:00Z"),
    };
    expect(toHandedItem(handed)).toEqual({
      id: "i3",
      label: "E 3",
      detail: "Läufer km 23",
      source: "RTW 1, KTW 2",
      announcedAt: "2026-12-06T10:00:00.000Z",
      expectedAt: null,
      incident: true,
    });
    expect(toHandedItem({ ...handed, vehicles: null }).source).toBe(
      "Einsatzleitung",
    );
  });
});
