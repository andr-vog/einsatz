import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseTile,
  TILE_FETCHES_PER_DAY,
  TILE_REQUESTS_PER_MINUTE,
  TileProxy,
  tileUpstreamUrl,
} from "./tile-proxy";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

const png = () =>
  new Response(PNG, { headers: { "content-type": "image/png" } });

const fetchReturning = (make: () => Response) => {
  const urls: string[] = [];
  const fetchTile = vi.fn(async (url: string) => {
    urls.push(url);
    return make();
  });
  return { fetchTile, urls };
};

const TILE = { source: "basemap", z: 12, x: 2170, y: 1323 } as const;

describe("parseTile", () => {
  it("reads source and z/x/y with or without .png", () => {
    expect(parseTile("basemap", "12", "2170", "1323.png")).toEqual(TILE);
    expect(parseTile("basemap", "12", "2170", "1323")).toEqual(TILE);
  });

  it.each([
    ["an unknown source", "maptiler", "2", "0", "0"],
    ["a zoom above 19", "basemap", "20", "0", "0"],
    ["x outside the zoom level", "basemap", "2", "4", "0"],
    ["y outside the zoom level", "basemap", "2", "0", "4"],
    ["a negative number", "basemap", "2", "-1", "0"],
    ["no number", "basemap", "2", "a", "0"],
    ["another file type", "basemap", "2", "0", "0.jpg"],
    ["a path", "basemap", "2", "0", "..%2F0"],
  ])("refuses %s", (_case, source, z, x, y) => {
    expect(parseTile(source, z, x, y)).toBeNull();
  });
});

describe("tileUpstreamUrl", () => {
  it("asks basemap.de at the BKG for the map", () => {
    expect(tileUpstreamUrl(TILE)).toBe(
      "https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/12/1323/2170.png",
    );
  });

  it("asks basemap.de at the BKG for the map in shades of grey", () => {
    expect(tileUpstreamUrl({ ...TILE, source: "basemap-grau" })).toBe(
      "https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_grau/default/GLOBAL_WEBMERCATOR/12/1323/2170.png",
    );
  });

  it("asks the BKG for the relief shading", () => {
    expect(tileUpstreamUrl({ ...TILE, source: "relief" })).toBe(
      "https://sgx.geodatenzentrum.de/wmts_basemapde_schummerung/tile/1.0.0/de_basemapde_web_raster_hillshade/default/GLOBAL_WEBMERCATOR/12/1323/2170.png",
    );
  });

  it("asks the LGL for the aerial images of the tile's square, the newest flight on top", () => {
    const url = new URL(
      tileUpstreamUrl({ source: "luftbild", z: 1, x: 1, y: 0 }, [
        "2022",
        "2023",
        "2024",
        "2025",
      ]),
    );
    expect(url.origin + url.pathname).toBe(
      "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_HIST_DOP_2020-2029",
    );
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      SERVICE: "WMS",
      REQUEST: "GetMap",
      VERSION: "1.3.0",
      LAYERS: "2022,2023,2024,2025",
      CRS: "EPSG:3857",
      WIDTH: "256",
      HEIGHT: "256",
      FORMAT: "image/jpeg",
    });
    const [minX, minY, maxX, maxY] = params.BBOX.split(",").map(Number);
    expect(minX).toBeCloseTo(0, 3);
    expect(minY).toBeCloseTo(0, 3);
    expect(maxX).toBeCloseTo(20037508.342789, 3);
    expect(maxY).toBeCloseTo(20037508.342789, 3);
  });

  it("asks the LGL for the street names of the tile's square, transparent", () => {
    const url = new URL(
      tileUpstreamUrl({ source: "beschriftung", z: 1, x: 1, y: 0 }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ALKIS_Basis_transparent",
    );
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      SERVICE: "WMS",
      REQUEST: "GetMap",
      VERSION: "1.3.0",
      LAYERS: "nora:ALKIS_Basis_Beschriftung_transparent",
      CRS: "EPSG:3857",
      WIDTH: "256",
      HEIGHT: "256",
      FORMAT: "image/png",
      TRANSPARENT: "TRUE",
    });
    // Die Kachel rechts oben der Zoomstufe 1: von Greenwich bis 180° Ost, vom Äquator nach Norden.
    const [minX, minY, maxX, maxY] = params.BBOX.split(",").map(Number);
    expect(minX).toBeCloseTo(0, 3);
    expect(minY).toBeCloseTo(0, 3);
    expect(maxX).toBeCloseTo(20037508.342789, 3);
    expect(maxY).toBeCloseTo(20037508.342789, 3);
  });
});

describe("TileProxy", () => {
  it("asks for the flight years the LGL's service names", async () => {
    const { fetchTile, urls } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile, undefined, {
      current: async () => ["2024", "2025", "2026"],
    });

    await proxy.respond({ source: "luftbild", z: 1, x: 1, y: 0 }, "user:a");

    expect(new URL(urls[0]).searchParams.get("LAYERS")).toBe("2024,2025,2026");
  });

  it("serves the tile from the source's tile server", async () => {
    const { fetchTile, urls } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    const response = await proxy.respond(TILE, "user:a");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toMatch(/^private/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG);
    expect(urls).toEqual([tileUpstreamUrl(TILE)]);
  });

  it("keeps the tiles of different sources apart", async () => {
    const { fetchTile, urls } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    await proxy.respond(TILE, "user:a");
    await proxy.respond({ ...TILE, source: "relief" }, "user:a");

    expect(urls).toEqual([
      tileUpstreamUrl(TILE),
      tileUpstreamUrl({ ...TILE, source: "relief" }),
    ]);
    expect(proxy.cachedTileCount).toBe(2);
  });

  it("serves a tile it already has from memory, also to another caller", async () => {
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    await proxy.respond(TILE, "user:a");
    const second = await proxy.respond(TILE, "view:b");

    expect(second.status).toBe(200);
    expect(fetchTile).toHaveBeenCalledTimes(1);
  });

  it("fetches a tile once for callers asking at the same time", async () => {
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    const answers = await Promise.all(
      [1, 2, 3].map(() => proxy.respond(TILE, "user:a")),
    );

    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(fetchTile).toHaveBeenCalledTimes(1);
  });

  it("fetches again after a week", async () => {
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);
    const now = Date.now();

    await proxy.respond(TILE, "user:a", now);
    await proxy.respond(TILE, "user:a", now + 8 * 24 * 60 * 60 * 1000);

    expect(fetchTile).toHaveBeenCalledTimes(2);
  });

  it("keeps at most its limit of tiles, dropping the least recently used", async () => {
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile, 2);
    const a = { source: "basemap", z: 1, x: 0, y: 0 } as const;
    const b = { source: "basemap", z: 1, x: 1, y: 0 } as const;
    const c = { source: "basemap", z: 1, x: 0, y: 1 } as const;

    await proxy.respond(a, "k");
    await proxy.respond(b, "k");
    await proxy.respond(a, "k");
    await proxy.respond(c, "k");
    expect(proxy.cachedTileCount).toBe(2);
    await proxy.respond(a, "k");
    expect(fetchTile).toHaveBeenCalledTimes(3);
    await proxy.respond(b, "k");
    expect(fetchTile).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["an error status", () => new Response("nope", { status: 403 })],
    [
      "no image",
      () =>
        new Response("<html>", { headers: { "content-type": "text/html" } }),
    ],
    [
      "an image over 1 MB",
      () =>
        new Response(new Uint8Array(1024 * 1024 + 1), {
          headers: { "content-type": "image/png" },
        }),
    ],
  ])(
    "answers 502 and keeps nothing when the tile server sends %s",
    async (_c, make) => {
      const proxy = new TileProxy(fetchReturning(make).fetchTile);

      const response = await proxy.respond(TILE, "user:a");

      expect(response.status).toBe(502);
      expect(proxy.cachedTileCount).toBe(0);
    },
  );

  it("answers 502 when the tile server cannot be reached", async () => {
    const proxy = new TileProxy(async () => {
      throw new TypeError("fetch failed");
    });

    expect((await proxy.respond(TILE, "user:a")).status).toBe(502);
  });

  it("refuses a caller over its budget for the minute, but not others, and lets it go on in the next minute", async () => {
    const proxy = new TileProxy(fetchReturning(png).fetchTile);
    const now = Date.now();

    for (let i = 0; i < TILE_REQUESTS_PER_MINUTE; i++) {
      await proxy.respond(TILE, "view:x", now);
    }
    const refused = await proxy.respond(TILE, "view:x", now + 1000);

    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("60");
    expect((await proxy.respond(TILE, "user:y", now)).status).toBe(200);
    expect((await proxy.respond(TILE, "view:x", now + 61_000)).status).toBe(
      200,
    );
  });

  describe("the budget of newly fetched tiles for the day", () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    /** Lauter verschiedene Kacheln einer Zoomstufe. */
    const tileNo = (i: number) => ({
      source: "basemap" as const,
      z: 7,
      x: i % 128,
      y: Math.floor(i / 128),
    });

    /** Holt so viele neue Kacheln, wie ein Budget am Tag darf; liefert den Zeitpunkt danach. */
    async function useUpTheDay(proxy: TileProxy, key: string, start: number) {
      // 1000 je Minute, damit nicht das Minutenbudget ablehnt.
      const at = (i: number) => start + Math.floor(i / 1000) * 60_000;
      for (let i = 0; i < TILE_FETCHES_PER_DAY; i++) {
        await proxy.respond(tileNo(i), key, at(i));
      }
      return at(TILE_FETCHES_PER_DAY);
    }

    it("fetches no further tile for a caller that used it up, and says for how long", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { fetchTile } = fetchReturning(png);
      const proxy = new TileProxy(fetchTile);
      const start = Date.now();

      const after = await useUpTheDay(proxy, "view:x", start);
      const refused = await proxy.respond(
        tileNo(TILE_FETCHES_PER_DAY),
        "view:x",
        after,
      );

      expect(refused.status).toBe(429);
      expect(Number(refused.headers.get("retry-after"))).toBe(
        (start + DAY_MS - after) / 1000,
      );
      expect(fetchTile).toHaveBeenCalledTimes(TILE_FETCHES_PER_DAY);
      // Einmal im Log, damit auffällt, wer das Kontingent aufbraucht.
      await proxy.respond(tileNo(TILE_FETCHES_PER_DAY + 1), "view:x", after);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("view:x"));
    });

    it("still serves that caller tiles from memory, and others new tiles", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { fetchTile } = fetchReturning(png);
      const proxy = new TileProxy(fetchTile);

      const after = await useUpTheDay(proxy, "view:x", Date.now());
      const fromMemory = await proxy.respond(
        tileNo(TILE_FETCHES_PER_DAY - 1),
        "view:x",
        after,
      );
      const other = await proxy.respond(
        tileNo(TILE_FETCHES_PER_DAY),
        "user:y",
        after,
      );

      expect(fromMemory.status).toBe(200);
      expect(other.status).toBe(200);
      expect(fetchTile).toHaveBeenCalledTimes(TILE_FETCHES_PER_DAY + 1);
    });

    it("lets the caller fetch again a day after its first tile", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const proxy = new TileProxy(fetchReturning(png).fetchTile);
      const start = Date.now();

      await useUpTheDay(proxy, "view:x", start);
      const nextDay = await proxy.respond(
        tileNo(TILE_FETCHES_PER_DAY),
        "view:x",
        start + DAY_MS,
      );

      expect(nextDay.status).toBe(200);
    });

    it("counts a fetch that brought no tile as well", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { fetchTile } = fetchReturning(
        () => new Response("nope", { status: 403 }),
      );
      const proxy = new TileProxy(fetchTile);

      const after = await useUpTheDay(proxy, "view:x", Date.now());
      const refused = await proxy.respond(
        tileNo(TILE_FETCHES_PER_DAY),
        "view:x",
        after,
      );

      expect(refused.status).toBe(429);
      expect(fetchTile).toHaveBeenCalledTimes(TILE_FETCHES_PER_DAY);
    });
  });
});
