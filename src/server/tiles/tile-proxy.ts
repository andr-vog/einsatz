/**
 * Kachel-Proxy der Lagekarte: Der Browser lädt Kacheln von der App, die App
 * holt sie mit dem MapTiler-Key bei MapTiler (ohne Key in der Entwicklung bei
 * OSM) und hält sie im Speicher. So erreicht der Key keinen Browser, und die
 * Adressen der Nutzer gehen nicht an MapTiler. Jede Sitzung und jeder
 * Ansichtslink hat ein eigenes Budget je Minute, damit niemand das Kontingent
 * für alle aufbrauchen kann.
 */

/** Höchste Zoomstufe, die die Karte anfragt (Leaflet-Standard). */
export const MAX_TILE_ZOOM = 19;
/** Kacheln je Budget und Minute; eine volle Bildschirmseite sind rund 60. */
export const TILE_REQUESTS_PER_MINUTE = 1200;
const WINDOW_MS = 60_000;
/** Kacheln im Speicher; eine OSM-Kachel hat meist 10 bis 40 KB. */
const CACHE_ENTRIES = 3000;
/** So lange gilt eine Kachel im Speicher und im Browser. */
const CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TILE_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;

export interface Tile {
  z: number;
  x: number;
  y: number;
}

/** Liest z/x/y aus der Adresse (`y` mit oder ohne `.png`); null, wenn es die Kachel nicht gibt. */
export function parseTile(z: string, x: string, y: string): Tile | null {
  const yDigits = y.endsWith(".png") ? y.slice(0, -4) : y;
  if (![z, x, yDigits].every((part) => /^\d{1,7}$/.test(part))) return null;
  const tile = { z: Number(z), x: Number(x), y: Number(yDigits) };
  if (tile.z > MAX_TILE_ZOOM) return null;
  const size = 2 ** tile.z;
  return tile.x < size && tile.y < size ? tile : null;
}

/**
 * Woher die App eine Kachel holt. In Produktion ist der MapTiler-Key Pflicht:
 * Die OSM-Kachelserver sind nicht für den Betrieb gedacht.
 */
export function tileUpstreamUrl({ z, x, y }: Tile): string {
  const key = process.env.MAPTILER_API_KEY;
  if (key) {
    return `https://api.maptiler.com/maps/openstreetmap/256/${z}/${x}/${y}.png?key=${encodeURIComponent(key)}`;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "MAPTILER_API_KEY ist nicht gesetzt. In Produktion lädt die Lagekarte Kacheln nur von MapTiler; Key unter https://cloud.maptiler.com/account/keys/ anlegen und als MAPTILER_API_KEY setzen.",
    );
  }
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

interface CachedTile {
  body: Uint8Array;
  contentType: string;
  storedAt: number;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class TileProxy {
  private readonly cache = new Map<string, CachedTile>();
  private readonly inFlight = new Map<string, Promise<CachedTile | null>>();
  private readonly budgets = new Map<
    string,
    { windowStart: number; used: number }
  >();

  constructor(
    private readonly fetchTile: Fetch = (url, init) => fetch(url, init),
    private readonly cacheEntries = CACHE_ENTRIES,
  ) {}

  /** Anzahl der Kacheln im Speicher – Beobachtungspunkt für Tests. */
  get cachedTileCount(): number {
    return this.cache.size;
  }

  /**
   * Antwortet mit der Kachel: aus dem Speicher, sonst vom Kachelserver. 429,
   * wenn das Budget `budgetKey` für diese Minute aufgebraucht ist; 502, wenn
   * der Kachelserver keine Kachel liefert.
   */
  async respond(
    tile: Tile,
    budgetKey: string,
    now = Date.now(),
  ): Promise<Response> {
    if (!this.spend(budgetKey, now)) {
      return new Response("Zu viele Kartenkacheln. Bitte kurz warten.", {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    }
    const cached = await this.load(tile, now);
    if (!cached) return new Response(null, { status: 502 });
    return new Response(new Uint8Array(cached.body), {
      headers: {
        "Content-Type": cached.contentType,
        "Content-Length": String(cached.body.length),
        "Cache-Control": `private, max-age=${CACHE_MS / 1000}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  private spend(key: string, now: number): boolean {
    let budget = this.budgets.get(key);
    if (!budget || now - budget.windowStart >= WINDOW_MS) {
      if (this.budgets.size > 10_000) this.sweepBudgets(now);
      budget = { windowStart: now, used: 0 };
      this.budgets.set(key, budget);
    }
    if (budget.used >= TILE_REQUESTS_PER_MINUTE) return false;
    budget.used += 1;
    return true;
  }

  private sweepBudgets(now: number): void {
    for (const [key, budget] of this.budgets) {
      if (now - budget.windowStart >= WINDOW_MS) this.budgets.delete(key);
    }
  }

  private async load(tile: Tile, now: number): Promise<CachedTile | null> {
    const key = `${tile.z}/${tile.x}/${tile.y}`;
    const cached = this.cache.get(key);
    if (cached && now - cached.storedAt < CACHE_MS) {
      // Zuletzt genutzte Kacheln ans Ende: Verdrängt wird vorne.
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    const running = this.inFlight.get(key);
    if (running) return running;
    const loading = this.fetchUpstream(tile, now).finally(() =>
      this.inFlight.delete(key),
    );
    this.inFlight.set(key, loading);
    const loaded = await loading;
    if (loaded) {
      this.cache.delete(key);
      this.cache.set(key, loaded);
      while (this.cache.size > this.cacheEntries) {
        const oldest = this.cache.keys().next().value;
        if (oldest === undefined) break;
        this.cache.delete(oldest);
      }
    }
    return loaded;
  }

  private async fetchUpstream(
    tile: Tile,
    now: number,
  ): Promise<CachedTile | null> {
    let response: Response;
    try {
      response = await this.fetchTile(tileUpstreamUrl(tile), {
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: "error",
        headers: { "User-Agent": "Lagefuehrung-Kachelproxy" },
      });
    } catch {
      return null;
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(contentType)) {
      await response.body?.cancel();
      return null;
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_TILE_BYTES) {
      await response.body?.cancel();
      return null;
    }
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.length > MAX_TILE_BYTES) return null;
    return { body, contentType, storedAt: now };
  }
}

const globalForTiles = globalThis as unknown as {
  einsatzTileProxy?: TileProxy;
};

/** Der prozessweite Kachel-Proxy, an `globalThis` gepinnt (überlebt HMR). */
globalForTiles.einsatzTileProxy ??= new TileProxy();
export const tileProxy: TileProxy = globalForTiles.einsatzTileProxy;
