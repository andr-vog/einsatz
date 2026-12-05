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

const TILE = { z: 12, x: 2170, y: 1323 };

describe("parseTile", () => {
  it("reads z/x/y with or without .png", () => {
    expect(parseTile("12", "2170", "1323.png")).toEqual(TILE);
    expect(parseTile("12", "2170", "1323")).toEqual(TILE);
  });

  it.each([
    ["a zoom above 19", "20", "0", "0"],
    ["x outside the zoom level", "2", "4", "0"],
    ["y outside the zoom level", "2", "0", "4"],
    ["a negative number", "2", "-1", "0"],
    ["no number", "2", "a", "0"],
    ["another file type", "2", "0", "0.jpg"],
    ["a path", "2", "0", "..%2F0"],
  ])("refuses %s", (_case, z, x, y) => {
    expect(parseTile(z, x, y)).toBeNull();
  });
});

describe("tileUpstreamUrl", () => {
  it("asks MapTiler with the key when one is set", () => {
    vi.stubEnv("MAPTILER_API_KEY", "geheim");
    expect(tileUpstreamUrl(TILE)).toBe(
      "https://api.maptiler.com/maps/openstreetmap/256/12/2170/1323.png?key=geheim",
    );
  });

  it("asks OSM in development without a key", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MAPTILER_API_KEY", "");
    expect(tileUpstreamUrl(TILE)).toBe(
      "https://tile.openstreetmap.org/12/2170/1323.png",
    );
  });

  it("refuses OSM in production, naming the missing key", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAPTILER_API_KEY", "");
    expect(() => tileUpstreamUrl(TILE)).toThrow(/MAPTILER_API_KEY/);
  });
});

describe("TileProxy", () => {
  it("serves the tile from MapTiler without passing the key to the browser", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "geheim");
    const { fetchTile, urls } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    const response = await proxy.respond(TILE, "user:a");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toMatch(/^private/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG);
    expect(urls).toEqual([expect.stringContaining("key=geheim")]);
    expect(JSON.stringify([...response.headers])).not.toContain("geheim");
  });

  it("serves a tile it already has from memory, also to another caller", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "k");
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    await proxy.respond(TILE, "user:a");
    const second = await proxy.respond(TILE, "view:b");

    expect(second.status).toBe(200);
    expect(fetchTile).toHaveBeenCalledTimes(1);
  });

  it("fetches a tile once for callers asking at the same time", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "k");
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);

    const answers = await Promise.all(
      [1, 2, 3].map(() => proxy.respond(TILE, "user:a")),
    );

    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(fetchTile).toHaveBeenCalledTimes(1);
  });

  it("fetches again after a week", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "k");
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile);
    const now = Date.now();

    await proxy.respond(TILE, "user:a", now);
    await proxy.respond(TILE, "user:a", now + 8 * 24 * 60 * 60 * 1000);

    expect(fetchTile).toHaveBeenCalledTimes(2);
  });

  it("keeps at most its limit of tiles, dropping the least recently used", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "k");
    const { fetchTile } = fetchReturning(png);
    const proxy = new TileProxy(fetchTile, 2);
    const a = { z: 1, x: 0, y: 0 };
    const b = { z: 1, x: 1, y: 0 };
    const c = { z: 1, x: 0, y: 1 };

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
      vi.stubEnv("MAPTILER_API_KEY", "k");
      const proxy = new TileProxy(fetchReturning(make).fetchTile);

      const response = await proxy.respond(TILE, "user:a");

      expect(response.status).toBe(502);
      expect(proxy.cachedTileCount).toBe(0);
    },
  );

  it("answers 502 when the tile server cannot be reached", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "k");
    const proxy = new TileProxy(async () => {
      throw new TypeError("fetch failed");
    });

    expect((await proxy.respond(TILE, "user:a")).status).toBe(502);
  });

  it("refuses a caller over its budget for the minute, but not others, and lets it go on in the next minute", async () => {
    vi.stubEnv("MAPTILER_API_KEY", "k");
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
      vi.stubEnv("MAPTILER_API_KEY", "k");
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
      vi.stubEnv("MAPTILER_API_KEY", "k");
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
      vi.stubEnv("MAPTILER_API_KEY", "k");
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
      vi.stubEnv("MAPTILER_API_KEY", "k");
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
