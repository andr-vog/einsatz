import { describe, expect, it, vi } from "vitest";
import {
  boundsOf,
  STOCK_MAX_ZOOM,
  STOCK_MIN_ZOOM,
  stockedTileCount,
  stockTileUrls,
  storeTiles,
} from "./tile-stock";

/** Ein Cache im Speicher mit URL-Text als Schlüssel. */
function memoryCache() {
  const store = new Map<string, Response>();
  return {
    store,
    match: async (url: string) => store.get(url),
    put: async (url: string, response: Response) => {
      store.set(url, response);
    },
    keys: async () => [...store.keys()].map((url) => ({ url })),
  } as unknown as Cache & { store: Map<string, Response> };
}

const noWait = async () => {};

describe("stockTileUrls", () => {
  // Rund 1 × 1 km um Steinheim an der Murr.
  const bounds = boundsOf({
    lat: 48.97,
    lng: 9.28,
    widthM: 1000,
    heightM: 1000,
  });

  it("takes every tile of the view from zoom 10 to 17, once", () => {
    const urls = stockTileUrls(bounds, ["karte"]);

    const zooms = new Set(urls.map((u) => Number(u.split("/")[3])));
    expect(Math.min(...zooms)).toBe(STOCK_MIN_ZOOM);
    expect(Math.max(...zooms)).toBe(STOCK_MAX_ZOOM);
    expect(urls.every((u) => u.startsWith("/kacheln/basemap/"))).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
    // Auf Zoom 17 ist eine Kachel hier rund 200 m breit: etwa 6 × 8 Kacheln.
    expect(urls.filter((u) => u.includes("/17/")).length).toBeGreaterThan(20);
    expect(urls.filter((u) => u.includes("/17/")).length).toBeLessThan(80);
  });

  it("shares the map between Karte and Gelände, and labels the aerial photo only from zoom 17", () => {
    const karte = stockTileUrls(bounds, ["karte"]);
    const both = stockTileUrls(bounds, ["karte", "gelaende"]);
    const aerial = stockTileUrls(bounds, ["luftbild"]);

    expect(both.length).toBe(karte.length * 2);
    expect(
      aerial
        .filter((u) => u.includes("/beschriftung/"))
        .every((u) => u.includes("/17/")),
    ).toBe(true);
  });

  it("serves a view link or the mobile view under its own path", () => {
    expect(stockTileUrls(bounds, ["karte"], "/m/x")[0]).toMatch(
      /^\/m\/x\/kacheln\/basemap\//,
    );
  });
});

describe("storeTiles", () => {
  const urls = ["/kacheln/basemap/10/1/1.png", "/kacheln/basemap/10/1/2.png"];

  it("loads the tiles into the stock and reports its progress", async () => {
    const cache = memoryCache();
    const progress = vi.fn();
    const load = vi.fn(async () => new Response("png"));

    const result = await storeTiles(urls, {
      cache,
      fetch: load,
      sleep: noWait,
      onProgress: progress,
    });

    expect(result).toEqual({ outcome: "fertig", stored: 2, failed: 0 });
    expect(await stockedTileCount(cache)).toBe(2);
    expect(progress).toHaveBeenLastCalledWith({ done: 2, total: 2 });
  });

  it("does not load again what is already stocked", async () => {
    const cache = memoryCache();
    await cache.put(urls[0], new Response("alt"));
    const load = vi.fn(async () => new Response("png"));

    await storeTiles(urls, { cache, fetch: load, sleep: noWait });

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("stops at the daily limit of the tile proxy", async () => {
    const load = vi.fn(
      async () =>
        new Response(null, { status: 429, headers: { "Retry-After": "3600" } }),
    );

    const result = await storeTiles(urls, {
      cache: memoryCache(),
      fetch: load,
      sleep: noWait,
    });

    expect(result).toEqual({ outcome: "tagesgrenze", stored: 0 });
  });

  it("waits out the minute budget and goes on", async () => {
    const sleep = vi.fn(noWait);
    const load = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "60" } }),
      )
      .mockResolvedValue(new Response("png"));

    const result = await storeTiles([urls[0]], {
      cache: memoryCache(),
      fetch: load,
      sleep,
    });

    expect(result).toEqual({ outcome: "fertig", stored: 1, failed: 0 });
    expect(sleep).toHaveBeenCalledWith(60_000);
  });

  it("skips a tile the services do not deliver", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValue(new Response("png"));

    expect(
      await storeTiles(urls, {
        cache: memoryCache(),
        fetch: load,
        sleep: noWait,
      }),
    ).toEqual({ outcome: "fertig", stored: 1, failed: 1 });
  });

  it("stops when cancelled", async () => {
    const controller = new AbortController();
    controller.abort();

    expect(
      await storeTiles(urls, {
        cache: memoryCache(),
        fetch: vi.fn(),
        sleep: noWait,
        signal: controller.signal,
      }),
    ).toEqual({ outcome: "abgebrochen", stored: 0 });
  });
});

describe("the stock and the service worker", () => {
  it("use the same store", async () => {
    const { readFileSync } = await import("node:fs");
    const { TILE_STOCK_CACHE } = await import("./tile-stock");

    expect(readFileSync("public/sw.js", "utf8")).toContain(
      `const TILE_STOCK = "${TILE_STOCK_CACHE}";`,
    );
  });
});
