import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Der PDF→PNG-Renderer lädt zur Laufzeit native Bindings (@napi-rs/canvas),
  // pdfjs und Schriftdateien aus node_modules. Würde Turbopack sie in die
  // Server-Action bündeln, brächen diese Pfade – daher extern halten.
  serverExternalPackages: [
    "pdf-to-png-converter",
    "@napi-rs/canvas",
    "pdfjs-dist",
    // Liest seine Standardschriften (AFM) zur Laufzeit aus node_modules.
    "pdfkit",
  ],
  experimental: {
    // Der Proxy (src/proxy.ts) läuft nur für Seitenaufrufe; einen Body tragen
    // dort höchstens Formulare vor der Hydrierung. Mehr als 1 MB puffert er
    // nicht. Uploads gehen an Route Handler, die selbst begrenzen.
    proxyClientMaxBodySize: "1mb",
  },
  poweredByHeader: false,
  // Der Einsatz heißt seit Spezifikation 13 Rahmeneinsatz. Alte Lesezeichen
  // und offene Tabs führen dauerhaft (308, Methode bleibt) auf die neuen
  // Routen, samt Unterpfaden und Query. Ansichtslinks (/view) sind unberührt.
  async redirects() {
    return [
      {
        source: "/operations/:path*",
        destination: "/rahmeneinsaetze/:path*",
        permanent: true,
      },
    ];
  },
  // Die Content-Security-Policy setzt src/proxy.ts je Seite (Nonce).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          { key: "Permissions-Policy", value: "geolocation=(self)" },
          { key: "X-Frame-Options", value: "DENY" },
          // Ansichtslinks, Einrichtungslinks und Raumcodes tragen ihr Token
          // im Pfad: Keine Suchmaschine soll sie aufnehmen (dazu robots.txt).
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          // Kein fremdes Fenster hält eine Referenz auf die App, und keine
          // fremde Seite bettet ihre Antworten ein.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        ],
      },
      {
        // Der Service Worker des Offline-Modus: Jede neue Fassung soll
        // sofort greifen, keine aus dem Browser-Cache.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
      {
        // Die Mobilansicht hinterlässt nichts auf dem Gerät (Spezifikation
        // 05), auch nicht im Browser-Cache oder für den Zurück-Knopf.
        source: "/m/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
