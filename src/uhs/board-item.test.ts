import { describe, expect, it } from "vitest";
import { toBoardItem } from "./board-item";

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
