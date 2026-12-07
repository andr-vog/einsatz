import { describe, expect, it } from "vitest";
import {
  DEVICE_KINDS,
  deviceKindLabel,
  isDeviceKind,
  stationKindOf,
} from "./device-kinds";

describe("device kinds", () => {
  it("offers the display, the UHS-Tablet and the BR-Tablet, named in German", () => {
    expect(DEVICE_KINDS.map(deviceKindLabel)).toEqual([
      "Anzeige",
      "UHS-Tablet",
      "BR-Tablet",
    ]);
  });

  it("knows only these kinds", () => {
    expect(isDeviceKind("bereitstellungsraum")).toBe(true);
    expect(isDeviceKind("fahrzeug")).toBe(false);
    expect(isDeviceKind(3)).toBe(false);
  });

  it("says at which kind of Stelle a device works", () => {
    expect(stationKindOf("anzeige")).toBeNull();
    expect(stationKindOf("uhs")).toBe("uhs");
    expect(stationKindOf("bereitstellungsraum")).toBe("bereitstellungsraum");
  });
});
