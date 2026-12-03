import { describe, expect, it } from "vitest";
import {
  MAX_VIEW_LINK_HOURS,
  VIEW_LINK_DURATIONS,
  viewLinkState,
} from "./view-link-state";

describe("viewLinkState", () => {
  const expiresAt = "2026-12-03T12:00:00Z";

  it("is gültig before it expires, abgelaufen from then on", () => {
    expect(
      viewLinkState(
        { expiresAt, revokedAt: null },
        new Date("2026-12-03T11:59:59Z"),
      ),
    ).toBe("gültig");
    expect(
      viewLinkState({ expiresAt, revokedAt: null }, new Date(expiresAt)),
    ).toBe("abgelaufen");
  });

  it("is widerrufen once revoked, expired or not", () => {
    const revokedAt = "2026-12-03T10:00:00Z";
    expect(
      viewLinkState({ expiresAt, revokedAt }, new Date("2026-12-03T11:00:00Z")),
    ).toBe("widerrufen");
    expect(
      viewLinkState({ expiresAt, revokedAt }, new Date("2026-12-04T00:00:00Z")),
    ).toBe("widerrufen");
  });
});

describe("VIEW_LINK_DURATIONS", () => {
  it("offers whole hours up to 7 days, the longest first", () => {
    expect(VIEW_LINK_DURATIONS[0].hours).toBe(MAX_VIEW_LINK_HOURS);
    for (const { hours } of VIEW_LINK_DURATIONS) {
      expect(Number.isInteger(hours)).toBe(true);
      expect(hours).toBeLessThanOrEqual(MAX_VIEW_LINK_HOURS);
    }
  });
});
