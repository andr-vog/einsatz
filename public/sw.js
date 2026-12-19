/*
 * Service Worker des Offline-Modus (Spezifikation 21). Registriert nur für
 * /rahmeneinsaetze/ (src/offline/service-worker.ts): Mobilansicht,
 * Helfergeräte und Patientenprotokoll bleiben ohne Offline-Daten
 * (Spezifikationen 04, 05, 20).
 *
 * Was er tut, und nur das:
 * - Die Lageansicht eines Rahmeneinsatzes (und ihr Kartenfenster) kommt aus
 *   dem Netz; jede geladene Fassung legt er ab. Ohne Netz zeigt er die
 *   zuletzt geladene, sonst einen kurzen Hinweis.
 * - Die Programmdateien (/_next/static, unveränderlich je Build) liefert er
 *   aus dem Speicher, sobald er sie einmal hatte.
 * - Kartenkacheln liefert er aus dem Kachelvorrat („Einsatzgebiet offline
 *   speichern“) oder aus den zuletzt gesehenen, sonst aus dem Netz.
 * Alles andere (Server-Actions, Live-Strom, Downloads, Uploads,
 * Patientenprotokoll) geht unverändert ans Netz und wird nie abgelegt.
 *
 * Abmelden leert alle Speicher (Nachricht „clear“).
 */

const PAGES = "einsatz-seiten-v1";
const STATIC = "einsatz-programm-v1";
const TILES = "einsatz-kacheln-v1";
const TILE_STOCK = "einsatz-kachelvorrat-v1";
const CACHES = [PAGES, STATIC, TILES, TILE_STOCK];
/** So viele zuletzt gesehene Kacheln bleiben liegen (je 10 bis 80 KB). */
const MAX_SEEN_TILES = 3000;
/** Nur die Lageansicht und das Kartenfenster eines Rahmeneinsatzes. */
const CACHED_PAGE =
  /^\/rahmeneinsaetze\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/karte)?\/?$/;

const OFFLINE_PAGE = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Keine Verbindung</title></head>
<body style="font-family: system-ui, sans-serif; padding: 2rem; max-width: 40rem">
<h1>Keine Verbindung</h1>
<p>Diese Seite war auf diesem Gerät noch nicht geöffnet und lässt sich ohne
Verbindung nicht anzeigen. Offline geht nur die Lageansicht eines
Rahmeneinsatzes, die hier schon einmal offen war.</p>
<p><a href="">Erneut versuchen</a></p>
</body></html>`;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("einsatz-") && !CACHES.includes(name))
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "clear") event.waitUntil(clearAll());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(fromCacheFirst(request, STATIC));
  } else if (url.pathname.startsWith("/kacheln/")) {
    event.respondWith(tile(request));
  } else if (request.mode === "navigate" && CACHED_PAGE.test(url.pathname)) {
    event.respondWith(page(request));
  }
});

/**
 * Legt eine Antwort ab, wenn es geht. Scheitert das (Speicher voll, etwa
 * durch den Kachelvorrat), gilt die Antwort trotzdem: Ein Fehler beim
 * Ablegen ist kein Netzfehler und darf nie eine ältere Fassung nach vorn
 * holen.
 */
async function keep(cache, key, response) {
  try {
    await cache.put(key, response);
    return true;
  } catch {
    return false;
  }
}

async function clearAll() {
  for (const name of await caches.keys()) {
    if (name.startsWith("einsatz-")) await caches.delete(name);
  }
}

async function fromCacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await keep(cache, request, response.clone());
  return response;
}

let seenSinceTrim = 0;

async function tile(request) {
  const cached =
    (await (await caches.open(TILE_STOCK)).match(request)) ??
    (await (await caches.open(TILES)).match(request));
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(TILES);
    if (!(await keep(cache, request, response.clone()))) return response;
    if (++seenSinceTrim >= 100) {
      seenSinceTrim = 0;
      const keys = await cache.keys();
      for (const old of keys.slice(0, Math.max(0, keys.length - MAX_SEEN_TILES)))
        await cache.delete(old);
    }
  }
  return response;
}

async function page(request) {
  const cache = await caches.open(PAGES);
  // Ohne Suchanteil: dieselbe Lageansicht, gleich mit welchem ?-Zusatz.
  const key = request.url.split("?")[0];
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const cached = await cache.match(key);
    if (cached) return cached;
    if (!(error instanceof TypeError)) throw error;
    return new Response(OFFLINE_PAGE, {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  // Eine Umleitung (etwa zur Anmeldung) ist keine Lageansicht.
  if (response.ok && !response.redirected)
    await keep(cache, key, response.clone());
  return response;
}
