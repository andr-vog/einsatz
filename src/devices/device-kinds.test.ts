import { describe, expect, it } from "vitest";
import { DEVICE_KINDS, deviceKindLabel, isDeviceKind } from "./device-kinds";

describe("device kinds", () => {
  it("offers the display and the UHS-Tablet, named in German", () => {
    expect(DEVICE_KINDS.map(deviceKindLabel)).toEqual([
      "Anzeige",
      "UHS-Tablet",
    ]);
  });

  it("knows only the kinds offered today", () => {
    expect(isDeviceKind("uhs")).toBe(true);
    expect(isDeviceKind("bereitstellungsraum")).toBe(false);
    expect(isDeviceKind(3)).toBe(false);
  });
});
