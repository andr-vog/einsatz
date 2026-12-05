const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende';

/**
 * Kachelquelle für die Lagekarte. Der Browser lädt die Kacheln von der App
 * (`src/server/tiles/tile-proxy.ts`): angemeldet unter `/kacheln`, über einen
 * Ansichtslink unter `/view/<token>/kacheln`. Die App holt sie mit
 * MapTiler-Key bei MapTiler (Gratis-Kontingent), sonst als Dev-Fallback bei
 * OSM; in Produktion ist der Key Pflicht. Die OSM-Attribution ist in beiden
 * Fällen enthalten.
 */
export function mapTileConfig(basePath = ""): {
  tileUrl: string;
  attribution: string;
} {
  const tileUrl = `${basePath}/kacheln/{z}/{x}/{y}.png`;
  if (process.env.MAPTILER_API_KEY) {
    return {
      tileUrl,
      attribution: `${OSM_ATTRIBUTION} · <a href="https://www.maptiler.com/">MapTiler</a>`,
    };
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "MAPTILER_API_KEY ist nicht gesetzt. In Produktion lädt die Lagekarte Kacheln nur von MapTiler; Key unter https://cloud.maptiler.com/account/keys/ anlegen und als MAPTILER_API_KEY setzen.",
    );
  }
  return { tileUrl, attribution: OSM_ATTRIBUTION };
}
