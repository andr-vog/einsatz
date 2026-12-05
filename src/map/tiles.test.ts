import { afterEach, describe, expect, it, vi } from "vitest";
import { mapTileConfig } from "./tiles";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("mapTileConfig", () => {
  it("uses public OSM tiles in development when no MapTiler key is set, with OSM attribution", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MAPTILER_API_KEY", "");
    const config = mapTileConfig();
    expect(config.tileUrl).toBe("/kacheln/{z}/{x}/{y}.png");
    expect(config.attribution).toMatch(/OpenStreetMap/);
    expect(config.attribution).not.toMatch(/MapTiler/);
  });

  it("loads tiles from the app, keeps the MapTiler key off the page and credits MapTiler and OSM", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAPTILER_API_KEY", "test-key");
    const config = mapTileConfig();
    expect(config.tileUrl).toBe("/kacheln/{z}/{x}/{y}.png");
    expect(JSON.stringify(config)).not.toContain("test-key");
    expect(config.attribution).toMatch(/OpenStreetMap/);
    expect(config.attribution).toMatch(/MapTiler/);
  });

  it("puts the tiles of a view link under the link's own path", () => {
    vi.stubEnv("MAPTILER_API_KEY", "test-key");
    expect(mapTileConfig("/view/abc").tileUrl).toBe(
      "/view/abc/kacheln/{z}/{x}/{y}.png",
    );
  });

  it.each([
    ["empty", ""],
    ["absent", undefined],
  ])(
    "refuses to fall back to OSM tiles in production, naming the missing key (%s)",
    (_kind, key) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("MAPTILER_API_KEY", key);
      expect(() => mapTileConfig()).toThrow(
        /MAPTILER_API_KEY.*(Produktion|production)/i,
      );
    },
  );
});
