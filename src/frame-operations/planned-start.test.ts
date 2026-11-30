import { describe, expect, it } from "vitest";
import { formatPlannedStart, plannedStartFromInput } from "./planned-start";

describe("plannedStartFromInput", () => {
  it("reads date and time of the form on the Berlin clock", () => {
    expect(plannedStartFromInput("2026-12-05T08:00")?.toISOString()).toBe(
      "2026-12-05T07:00:00.000Z",
    );
    expect(plannedStartFromInput("2026-07-04T08:00")?.toISOString()).toBe(
      "2026-07-04T06:00:00.000Z",
    );
  });

  it("is null without a value", () => {
    expect(plannedStartFromInput("")).toBeNull();
    expect(plannedStartFromInput("  ")).toBeNull();
  });

  it.each([
    "morgen",
    "2026-12-05",
    "2026-13-05T08:00",
    "2026-02-30T08:00",
    "2026-12-05T24:00",
  ])("is undefined for „%s“", (value) => {
    expect(plannedStartFromInput(value)).toBeUndefined();
  });
});

describe("formatPlannedStart", () => {
  it("shows weekday, date and time on the Berlin clock", () => {
    expect(formatPlannedStart("2026-12-05T07:00:00.000Z")).toBe(
      "Sa., 05.12.2026, 08:00",
    );
  });
});
