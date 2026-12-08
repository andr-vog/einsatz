import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DEVICE_SETTINGS,
  readDeviceSettings,
  STORAGE_KEY,
  takeLegacyDark,
  useDeviceSettings,
  writeDeviceSettings,
} from "./device-settings";

afterEach(() => localStorage.clear());

const stored = (value: string) => ({ getItem: () => value });

describe("readDeviceSettings", () => {
  it("reads what was written", () => {
    const settings = { dashboardId: "abc", zoom: 150 };
    writeDeviceSettings(settings);
    expect(readDeviceSettings()).toEqual(settings);
  });

  it("falls back to the defaults without anything stored", () => {
    expect(readDeviceSettings()).toEqual(DEFAULT_DEVICE_SETTINGS);
    expect(readDeviceSettings(null)).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it.each([
    ["no JSON", "{"],
    ["no object", "7"],
  ])("falls back to the defaults for %s", (_, raw) => {
    expect(readDeviceSettings(stored(raw))).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it("drops single unusable values", () => {
    expect(
      readDeviceSettings(stored(JSON.stringify({ dashboardId: 5, zoom: 137 }))),
    ).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it("survives a storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("x");
      },
      setItem: () => {
        throw new Error("x");
      },
    };
    expect(readDeviceSettings(broken)).toEqual(DEFAULT_DEVICE_SETTINGS);
    expect(() =>
      writeDeviceSettings(DEFAULT_DEVICE_SETTINGS, broken),
    ).not.toThrow();
  });
});

describe("useDeviceSettings", () => {
  it("loads the stored settings and remembers every change", () => {
    writeDeviceSettings({ dashboardId: "abc", zoom: 125 });
    const { result } = renderHook(() => useDeviceSettings());
    expect(result.current[0].zoom).toBe(125);

    act(() => result.current[1]({ zoom: 200 }));

    expect(result.current[0]).toEqual({ dashboardId: "abc", zoom: 200 });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual(
      result.current[0],
    );
  });
});

describe("takeLegacyDark", () => {
  it("meldet den alten Dunkel-Schalter einmal und löscht ihn", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ dashboardId: "abc", zoom: 150, dark: true }),
    );

    expect(takeLegacyDark()).toBe(true);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "")).toEqual({
      dashboardId: "abc",
      zoom: 150,
    });
    expect(takeLegacyDark()).toBe(false);
  });

  it("löscht auch einen ausgeschalteten Schalter, ohne ihn zu melden", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ zoom: 100, dark: false }),
    );

    expect(takeLegacyDark()).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{"zoom":100}');
  });

  it("meldet nichts ohne gespeicherte oder mit kaputten Einstellungen", () => {
    expect(takeLegacyDark()).toBe(false);
    localStorage.setItem(STORAGE_KEY, "{");
    expect(takeLegacyDark()).toBe(false);
    expect(takeLegacyDark(null)).toBe(false);
  });
});
