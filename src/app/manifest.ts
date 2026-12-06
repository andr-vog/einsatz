import type { MetadataRoute } from "next";
import { PRIMARY_COLOR } from "./theme";

/**
 * Minimales Web-App-Manifest: installierbar, Vollbild, Icon. Den Offline-Modus
 * trägt der Service Worker (`public/sw.js`), nur für die Rahmeneinsätze.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lageführung",
    short_name: "Lageführung",
    description: "Schlanke Lageführung für den Katastrophenschutz",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: PRIMARY_COLOR,
    lang: "de",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    // Rechtsklick auf das App-Symbol: das Kartenfenster für den zweiten
    // Bildschirm, ohne dass die App selbst ein Fenster öffnet (Spezifikation 17).
    shortcuts: [
      {
        name: "Kartenfenster",
        short_name: "Karte",
        description: "Lagekarte des Rahmeneinsatzes im Hauptfenster",
        url: "/karte",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
      },
      // Das Dashboard-Fenster für einen weiteren Bildschirm (Spezifikation 23).
      {
        name: "Dashboard",
        short_name: "Dashboard",
        description: "Dashboard des Rahmeneinsatzes im Hauptfenster",
        url: "/dashboard",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
      },
    ],
  };
}
