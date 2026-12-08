import { isTileSource, type TileSource } from "@/map/tiles";
import {
  AERIAL_SERVICE,
  AerialYears,
  FALLBACK_AERIAL_YEARS,
} from "./aerial-years";

/**
 * Kachel-Proxy der Lagekarte: Der Browser lädt Kacheln von der App, die App
 * holt sie bei den amtlichen Kachelservern (basemap.de und Schummerung beim
 * BKG, Luftbild und Beschriftung beim LGL Baden-Württemberg) und hält sie im
 * Speicher. So gehen die Adressen der Nutzer nicht an die Dienste, und der
 * Browser braucht nur die App (CSP). Beide Lizenzen (CC BY 4.0,
 * dl-de/by-2-0) erlauben das Vervielfältigen mit Quellenvermerk; der steht in
 * der Karte. Jede Sitzung und jeder Ansichtslink hat ein eigenes Budget, damit
 * niemand die Dienste über die App überlastet: Anfragen je Minute und neu
 * geholte Kacheln je Tag.
 */

/** Höchste Zoomstufe, die die Karte anfragt (Leaflet-Standard). */
export const MAX_TILE_ZOOM = 19;
/** Kacheln je Budget und Minute; eine volle Bildschirmseite sind rund 60. */
export const TILE_REQUESTS_PER_MINUTE = 1200;
/**
 * Neu beim Kachelserver geholte Kacheln je Budget und Tag; was im Speicher
 * liegt, zählt nicht. Das Minutenbudget allein ließe ein einzelnes Budget
 * über 1,7 Millionen Kacheln am Tag bei den Diensten holen.
 */
export const TILE_FETCHES_PER_DAY = 10_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Kacheln im Speicher; eine Kachel hat meist 10 bis 80 KB. */
const CACHE_ENTRIES = 3000;
/** So lange gilt eine Kachel im Speicher und im Browser. */
const CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TILE_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;

export interface Tile {
  source: TileSource;
  z: number;
  x: number;
  y: number;
}

/**
 * Liest Quelle und z/x/y aus der Adresse (`y` mit oder ohne `.png`); null,
 * wenn es die Quelle oder die Kachel nicht gibt.
 */
export function parseTile(
  source: string,
  z: string,
  x: string,
  y: string,
): Tile | null {
  if (!isTileSource(source)) return null;
  const yDigits = y.endsWith(".png") ? y.slice(0, -4) : y;
  if (![z, x, yDigits].every((part) => /^\d{1,7}$/.test(part))) return null;
  const tile = { source, z: Number(z), x: Number(x), y: Number(yDigits) };
  if (tile.z > MAX_TILE_ZOOM) return null;
  const size = 2 ** tile.z;
  return tile.x < size && tile.y < size ? tile : null;
}

const BKG = "https://sgx.geodatenzentrum.de";
const LGL = "https://owsproxy.lgl-bw.de/owsproxy/ows";
/** Halber Erdumfang in Web Mercator (EPSG:3857), in Metern. */
const MERCATOR_HALF = 20037508.342789244;

/** Das Rechteck einer Kachel in EPSG:3857: minX,minY,maxX,maxY. */
function mercatorBox({ z, x, y }: Tile): string {
  const size = (2 * MERCATOR_HALF) / 2 ** z;
  const minX = -MERCATOR_HALF + x * size;
  const maxY = MERCATOR_HALF - y * size;
  return [minX, maxY - size, minX + size, maxY].join(",");
}

const query = (params: Record<string, string>) =>
  new URLSearchParams(params).toString();

/**
 * Woher die App eine Kachel holt; alle Dienste sind frei und ohne Schlüssel.
 * `aerialYears`: die Befliegungsjahre des Luftbilds, ältestes zuerst (siehe
 * aerial-years.ts).
 */
export function tileUpstreamUrl(
  tile: Tile,
  aerialYears: readonly string[] = FALLBACK_AERIAL_YEARS,
): string {
  const { z, x, y } = tile;
  switch (tile.source) {
    case "basemap":
      return `${BKG}/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/${z}/${y}/${x}.png`;
    case "basemap-grau":
      return `${BKG}/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_grau/default/GLOBAL_WEBMERCATOR/${z}/${y}/${x}.png`;
    case "relief":
      return `${BKG}/wmts_basemapde_schummerung/tile/1.0.0/de_basemapde_web_raster_hillshade/default/GLOBAL_WEBMERCATOR/${z}/${y}/${x}.png`;
    case "luftbild":
      // Der Dienst des aktuellen Luftbilds (WMTS/WMS_LGL-BW_ATKIS_DOP_20_C)
      // liefert seit Dezember 2026 keine Kacheln mehr. Die Jahrgänge kommen
      // aus dem Dienst der Befliegungen je Jahr; das Land wird im Wechsel je
      // zur Hälfte beflogen, der neueste Jahrgang liegt oben, wo er fehlt,
      // scheint der ältere durch.
      return `${AERIAL_SERVICE}?${query({
        SERVICE: "WMS",
        REQUEST: "GetMap",
        VERSION: "1.3.0",
        LAYERS: aerialYears.join(","),
        STYLES: "",
        CRS: "EPSG:3857",
        BBOX: mercatorBox(tile),
        WIDTH: "256",
        HEIGHT: "256",
        FORMAT: "image/jpeg",
      })}`;
    case "beschriftung":
      return `${LGL}/WMS_LGL-BW_ALKIS_Basis_transparent?${query({
        SERVICE: "WMS",
        REQUEST: "GetMap",
        VERSION: "1.3.0",
        LAYERS: "nora:ALKIS_Basis_Beschriftung_transparent",
        STYLES: "",
        CRS: "EPSG:3857",
        BBOX: mercatorBox(tile),
        WIDTH: "256",
        HEIGHT: "256",
        FORMAT: "image/png",
        TRANSPARENT: "TRUE",
      })}`;
  }
}

interface CachedTile {
  body: Uint8Array;
  contentType: string;
  storedAt: number;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Ein volles Budget: wie lange noch, und ob es zum ersten Mal ablehnt. */
interface Refusal {
  retryAfterSeconds: number;
  first: boolean;
}

/**
 * Zählt je Schlüssel in festen Zeitfenstern; das Fenster eines Schlüssels
 * beginnt mit seiner ersten Buchung.
 */
class Budget {
  private readonly windows = new Map<
    string,
    { start: number; used: number; refused: boolean }
  >();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Bucht eine Einheit für `key`; null, wenn noch Platz war. */
  spend(key: string, now: number): Refusal | null {
    let window = this.windows.get(key);
    if (!window || now - window.start >= this.windowMs) {
      if (this.windows.size > 10_000) this.sweep(now);
      window = { start: now, used: 0, refused: false };
      this.windows.set(key, window);
    }
    if (window.used >= this.limit) {
      const first = !window.refused;
      window.refused = true;
      return {
        retryAfterSeconds: Math.ceil(
          (window.start + this.windowMs - now) / 1000,
        ),
        first,
      };
    }
    window.used += 1;
    return null;
  }

  private sweep(now: number): void {
    for (const [key, window] of this.windows) {
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    }
  }
}

const tooMany = (message: string, retryAfterSeconds: number) =>
  new Response(message, {
    status: 429,
    headers: { "Retry-After": String(retryAfterSeconds) },
  });

export class TileProxy {
  private readonly cache = new Map<string, CachedTile>();
  private readonly inFlight = new Map<string, Promise<CachedTile | null>>();
  private readonly requests = new Budget(TILE_REQUESTS_PER_MINUTE, MINUTE_MS);
  private readonly fetches = new Budget(TILE_FETCHES_PER_DAY, DAY_MS);

  constructor(
    private readonly fetchTile: Fetch = (url, init) => fetch(url, init),
    private readonly cacheEntries = CACHE_ENTRIES,
    private readonly aerialYears: Pick<
      AerialYears,
      "current"
    > = new AerialYears(fetchTile),
  ) {}

  /** Anzahl der Kacheln im Speicher – Beobachtungspunkt für Tests. */
  get cachedTileCount(): number {
    return this.cache.size;
  }

  /**
   * Antwortet mit der Kachel: aus dem Speicher, sonst vom Kachelserver. 429,
   * wenn das Budget `budgetKey` für diese Minute aufgebraucht ist oder für
   * diesen Tag keine neue Kachel mehr holen darf; 502, wenn der Kachelserver
   * keine Kachel liefert.
   */
  async respond(
    tile: Tile,
    budgetKey: string,
    now = Date.now(),
  ): Promise<Response> {
    if (this.requests.spend(budgetKey, now)) {
      return tooMany("Zu viele Kartenkacheln. Bitte kurz warten.", 60);
    }
    const key = `${tile.source}/${tile.z}/${tile.x}/${tile.y}`;
    let loading = this.fromMemory(key, now) ?? this.inFlight.get(key);
    if (!loading) {
      const full = this.fetches.spend(budgetKey, now);
      if (full) {
        if (full.first) {
          console.warn(
            `Kachel-Budget ${budgetKey} hat die Tagesgrenze von ${TILE_FETCHES_PER_DAY} neu geholten Kacheln erreicht und bekommt vorerst nur Kacheln aus dem Speicher.`,
          );
        }
        return tooMany(
          "Tagesgrenze für neue Kartenkacheln erreicht.",
          full.retryAfterSeconds,
        );
      }
      loading = this.fetchAndKeep(key, tile, now);
    }
    const cached = await loading;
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

  /** Die Kachel aus dem Speicher, solange sie gilt. */
  private fromMemory(key: string, now: number): CachedTile | undefined {
    const cached = this.cache.get(key);
    if (!cached || now - cached.storedAt >= CACHE_MS) return undefined;
    // Zuletzt genutzte Kacheln ans Ende: Verdrängt wird vorne.
    this.cache.delete(key);
    this.cache.set(key, cached);
    return cached;
  }

  /**
   * Holt die Kachel vom Kachelserver und legt sie in den Speicher. Wer
   * währenddessen dieselbe Kachel will, wartet über `inFlight` mit.
   */
  private fetchAndKeep(
    key: string,
    tile: Tile,
    now: number,
  ): Promise<CachedTile | null> {
    const loading = this.fetchUpstream(tile, now)
      .then((loaded) => {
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
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, loading);
    return loading;
  }

  private async fetchUpstream(
    tile: Tile,
    now: number,
  ): Promise<CachedTile | null> {
    const years =
      tile.source === "luftbild" ? await this.aerialYears.current(now) : [];
    let response: Response;
    try {
      response = await this.fetchTile(tileUpstreamUrl(tile, years), {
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
