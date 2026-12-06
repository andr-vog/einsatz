import { type MapStyleId, mapStyles } from "@/map/tiles";
import type { ViewExtent } from "@/map/view";

/**
 * Der Kachelvorrat des Offline-Modus: „Ausschnitt offline speichern“ lädt die
 * Kacheln des sichtbaren Ausschnitts vorab in den Speicher des Browsers, aus
 * dem der Service Worker (`public/sw.js`) sie ohne Netz liefert.
 */

/** Der Speicher des Vorrats; derselbe Name wie in `public/sw.js`. */
export const TILE_STOCK_CACHE = "einsatz-kachelvorrat-v1";
/** Bis zu dieser Zoomstufe (Straßenzüge, Hausnummern) lädt der Vorrat. */
export const STOCK_MAX_ZOOM = 17;
/** Ab dieser Zoomstufe lädt der Vorrat (ganzer Landkreis). */
export const STOCK_MIN_ZOOM = 10;
/**
 * Mehr Kacheln lädt ein Vorrat nicht: die Tagesgrenze des Kachel-Proxys je
 * Sitzung (`TILE_FETCHES_PER_DAY` in src/server/tiles/tile-proxy.ts).
 */
export const STOCK_MAX_TILES = 10_000;
/** So viele Kacheln lädt der Vorrat gleichzeitig. */
const PARALLEL = 4;
/**
 * Höchstens so viele Kacheln je Sekunde, unter dem Minutenbudget des Proxys
 * (`TILE_REQUESTS_PER_MINUTE`, 1200), damit die Karte daneben nutzbar bleibt.
 */
export const STOCK_TILES_PER_SECOND = 15;
/** Ein 429 mit höchstens so langer Wartezeit ist das Minutenbudget, nicht die Tagesgrenze. */
const MINUTE_BUDGET_SECONDS = 60;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const METERS_PER_DEGREE = 111_320;

/** Die Grenzen eines Ausschnitts in Grad. */
export interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export function boundsOf(view: ViewExtent): Bounds {
  const dLat = view.heightM / 2 / METERS_PER_DEGREE;
  const dLng =
    view.widthM /
    2 /
    (METERS_PER_DEGREE * Math.cos((view.lat * Math.PI) / 180));
  return {
    north: view.lat + dLat,
    south: view.lat - dLat,
    east: view.lng + dLng,
    west: view.lng - dLng,
  };
}

const tileX = (lng: number, z: number) =>
  Math.floor(((lng + 180) / 360) * 2 ** z);
const tileY = (lat: number, z: number) => {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z,
  );
};

/**
 * Die Adressen der Kacheln, die die gewählten Kartenstile im Ausschnitt von
 * Zoom 10 bis 17 brauchen, jede einmal (Gelände und Karte teilen sich die
 * Karte). Eine Ebene ab einer Zoomstufe (Beschriftung im Luftbild) zählt erst
 * ab dort.
 */
export function stockTileUrls(
  bounds: Bounds,
  styles: MapStyleId[],
  basePath = "",
): string[] {
  const layers = mapStyles()
    .filter((style) => styles.includes(style.id))
    .flatMap((style) => style.layers);
  const urls = new Set<string>();
  for (const layer of layers) {
    for (
      let z = Math.max(STOCK_MIN_ZOOM, layer.minZoom ?? 0);
      z <= STOCK_MAX_ZOOM;
      z++
    ) {
      const [x0, x1] = [tileX(bounds.west, z), tileX(bounds.east, z)];
      const [y0, y1] = [tileY(bounds.north, z), tileY(bounds.south, z)];
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++)
          urls.add(`${basePath}/kacheln/${layer.source}/${z}/${x}/${y}.png`);
    }
  }
  return [...urls];
}

export interface StockProgress {
  done: number;
  total: number;
}

export type StockResult =
  | { outcome: "fertig"; stored: number; failed: number }
  | { outcome: "abgebrochen"; stored: number }
  | { outcome: "tagesgrenze"; stored: number };

/**
 * Lädt die Kacheln in den Vorrat; was schon darin liegt, lädt es nicht noch
 * einmal. Hört auf, wenn der Proxy die Tagesgrenze meldet (429) oder `signal`
 * abbricht; eine einzelne fehlende Kachel überspringt es.
 */
export async function storeTiles(
  urls: string[],
  options: {
    onProgress?: (progress: StockProgress) => void;
    signal?: AbortSignal;
    cache?: Cache;
    fetch?: typeof fetch;
    sleep?: (ms: number) => Promise<unknown>;
  } = {},
): Promise<StockResult> {
  const cache = options.cache ?? (await caches.open(TILE_STOCK_CACHE));
  const load = options.fetch ?? fetch;
  const sleep = options.sleep ?? wait;
  // Gleichmäßig verteilt: jede Anfrage bekommt ihren eigenen Zeitpunkt.
  let nextStart = 0;
  const pace = async () => {
    const now = Date.now();
    const at = Math.max(now, nextStart);
    nextStart = at + 1000 / STOCK_TILES_PER_SECOND;
    if (at > now) await sleep(at - now);
  };
  let next = 0;
  let done = 0;
  let stored = 0;
  let failed = 0;
  let limited = false;
  const worker = async () => {
    while (next < urls.length && !limited && !options.signal?.aborted) {
      const url = urls[next++];
      if (!(await cache.match(url))) {
        try {
          await pace();
          let response = await load(url, { signal: options.signal });
          const retryAfter = Number(response.headers.get("Retry-After") ?? 0);
          if (response.status === 429 && retryAfter <= MINUTE_BUDGET_SECONDS) {
            await sleep(retryAfter * 1000);
            response = await load(url, { signal: options.signal });
          }
          if (response.status === 429) limited = true;
          else if (response.ok) {
            await cache.put(url, response);
            stored++;
          } else failed++;
        } catch {
          if (options.signal?.aborted) break;
          failed++;
        }
      }
      done++;
      options.onProgress?.({ done, total: urls.length });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (limited) return { outcome: "tagesgrenze", stored };
  if (options.signal?.aborted) return { outcome: "abgebrochen", stored };
  return { outcome: "fertig", stored, failed };
}

/** Wie viele Kacheln im Vorrat liegen. */
export async function stockedTileCount(cache?: Cache): Promise<number> {
  const store = cache ?? (await caches.open(TILE_STOCK_CACHE));
  return (await store.keys()).length;
}

/** Leert den Vorrat. */
export async function clearTileStock(): Promise<void> {
  await caches.delete(TILE_STOCK_CACHE);
}
