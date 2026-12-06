import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/** .ts-Tests, die trotzdem ein DOM brauchen (Browser-Hooks, Leaflet, Storage). */
const browserTestsInTs = [
  "src/map/use*.test.ts",
  "src/app/use*.test.ts",
  "src/journal/use*.test.ts",
  "src/map/leaflet-*.test.ts",
  "src/map/search-hit-pin.test.ts",
  "src/map/location-popup.test.ts",
  "src/map/symbol-label.test.ts",
  "src/map/kml-layer.test.ts",
  "src/map/last-view-storage.test.ts",
  "src/journal/entry-route-storage.test.ts",
  "src/journal/offline-queue.test.ts",
  "src/app/start-choice.test.ts",
  "src/dashboard/device-settings.test.ts",
  "src/dashboard/use*.test.ts",
];

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    setupFiles: ["./src/test/fast-bcrypt.ts", "./src/test/fail-on-console.ts"],
    // Ein fester Testschlüssel, damit verschlüsselte Geheimnisse (TOTP) ohne
    // die Warnung zum Entwicklungsschlüssel laufen; Tests zum Schlüssel selbst
    // setzen ihn per vi.stubEnv um.
    // W3W_API_KEY ist leer: kein Test fragt den echten Dienst mit dem
    // Schlüssel der Entwicklungsumgebung; Tests, die einen brauchen, setzen
    // einen erfundenen per vi.stubEnv.
    env: {
      AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      W3W_API_KEY: "",
    },
    // jsdom kostet ~3 s Aufbau je Testdatei; nur Tests, die ein DOM brauchen
    // (Komponenten, Browser-Hooks, Leaflet), bekommen es. Alles andere läuft
    // unter Node.
    projects: [
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          setupFiles: ["./src/test/setup.ts"],
          include: ["src/**/*.test.tsx", ...browserTestsInTs],
        },
      },
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: [
            "src/**/*.test.ts",
            "scripts/**/*.test.ts",
            "next.config.test.ts",
          ],
          exclude: browserTestsInTs,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "next.config.ts"],
      exclude: ["**/*.test.*"],
      reporter: ["json-summary", "text-summary"],
      reportsDirectory: "coverage",
    },
    // `taktische-zeichen-core` enthält im veröffentlichten Build versehentliche
    // console.log-Aufrufe beim Base64-Kodieren der dataUrl. Beim Rendern von
    // Kartenzeichen fluten diese das Testprotokoll mit dem kompletten SVG.
    // Nur diese Debug-Zeilen ausblenden, alle übrigen Logs bleiben sichtbar.
    onConsoleLog(log) {
      if (log.startsWith("using Buffer to encode base64:")) return false;
      if (log.startsWith("using Array to encode base64:")) return false;
    },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` ist ein Next.js-Build-Marker, kein installiertes Paket –
      // im Test auf einen leeren Stub umbiegen, damit Servermodule importierbar sind.
      "server-only": fileURLToPath(
        new URL("./src/test/server-only-stub.ts", import.meta.url),
      ),
    },
  },
});
