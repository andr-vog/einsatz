import { describe, expect, it } from "vitest";
import { liveState, liveStateText } from "./live-state";
import { STALE_AFTER_MS } from "./staleness";

const NOW = Date.parse("2026-11-29T10:00:00Z");
const ago = (ms: number) => new Date(NOW - ms);

describe("liveState", () => {
  it("is live while the last Traccar position is younger than 3 minutes", () => {
    expect(liveState("traccar", ago(STALE_AFTER_MS), NOW)).toBe("live");
  });

  it("is stale once the last Traccar position is older", () => {
    expect(liveState("traccar", ago(STALE_AFTER_MS + 1), NOW)).toBe("stale");
  });

  it("is none without a tracker or when placed by hand", () => {
    expect(liveState("manual", null, NOW)).toBe("none");
    expect(liveState("manual", ago(1000), NOW)).toBe("none");
    expect(liveState("traccar", null, NOW)).toBe("none");
  });

  it("names each state for screen readers", () => {
    expect(liveStateText("live")).toBe("Position aktuell");
    expect(liveStateText("stale")).toBe("Position veraltet");
    expect(liveStateText("none")).toBe("ohne Ortung");
  });
});
