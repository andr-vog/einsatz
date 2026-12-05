import { describe, expect, it } from "vitest";
import {
  frameOperationNumber,
  withFrameOperationNumber,
} from "./frame-operation-number";

describe("frameOperationNumber", () => {
  it("shows year and a three-digit running number", () => {
    expect(frameOperationNumber(2026, 14)).toBe("2026-014");
  });

  it("grows beyond three digits", () => {
    expect(frameOperationNumber(2026, 1234)).toBe("2026-1234");
  });
});

describe("withFrameOperationNumber", () => {
  it("puts the number in front of a Protokoll or Einsatz", () => {
    expect(withFrameOperationNumber("2026-014", "P 12")).toBe(
      "2026-014 / P 12",
    );
  });
});
