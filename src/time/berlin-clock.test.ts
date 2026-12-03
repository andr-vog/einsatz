import { describe, expect, it } from "vitest";
import { berlinInstant, berlinParts, formatBerlinShort } from "./berlin-clock";

describe("berlinParts", () => {
  it("reads a moment on the Berlin clock, in winter and in summer", () => {
    expect(berlinParts(new Date("2026-12-05T07:30:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 5,
      hour: 8,
      minute: 30,
    });
    expect(berlinParts(new Date("2026-07-01T22:15:00Z"))).toEqual({
      year: 2026,
      month: 7,
      day: 2,
      hour: 0,
      minute: 15,
    });
  });
});

describe("berlinInstant", () => {
  it("is the moment the Berlin clock shows the given day and time", () => {
    expect(new Date(berlinInstant(2026, 12, 5, 8, 30)).toISOString()).toBe(
      "2026-12-05T07:30:00.000Z",
    );
    expect(new Date(berlinInstant(2026, 7, 2, 0, 15)).toISOString()).toBe(
      "2026-07-01T22:15:00.000Z",
    );
  });

  it("holds on the days the clock changes", () => {
    expect(new Date(berlinInstant(2026, 3, 29, 12, 0)).toISOString()).toBe(
      "2026-03-29T10:00:00.000Z",
    );
    expect(new Date(berlinInstant(2026, 10, 25, 12, 0)).toISOString()).toBe(
      "2026-10-25T11:00:00.000Z",
    );
  });

  it("rolls an overflowing day into the next month", () => {
    expect(new Date(berlinInstant(2026, 1, 0, 9, 0)).toISOString()).toBe(
      "2025-12-31T08:00:00.000Z",
    );
  });
});

describe("formatBerlinShort", () => {
  it("shows date and time on the Berlin clock as in the ETB", () => {
    expect(formatBerlinShort(new Date("2026-12-03T18:12:00Z"))).toBe(
      "03.12.26, 19:12",
    );
    expect(formatBerlinShort("2026-07-01T22:15:00Z")).toBe("02.07.26, 00:15");
  });
});
