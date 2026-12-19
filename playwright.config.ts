import { defineConfig } from "@playwright/test";
import { E2E_AUTH_ENCRYPTION_KEY, e2eDatabaseUrl } from "./e2e/database";

/**
 * Browser- und Mehrbenutzertests gegen den Produktions-Build
 * (Spezifikation 27, PR 6). Start: `npm run build`, dann `npm run e2e`.
 * Die Tests teilen sich eine Datenbank und einen Server; jeder legt seinen
 * eigenen Rahmeneinsatz und seine eigenen Fahrzeuge an.
 */
const PORT = 3100;
export const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: /.*\.(spec|setup)\.ts$/,
  // Ein Server-Prozess, ein Event-Bus: nacheinander, damit sich die Tests
  // keine Live-Verbindungen und Anmeldecodes streitig machen.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 800 },
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "off",
  },
  projects: [
    { name: "anmelden", testMatch: /anmelden\.setup\.ts$/ },
    {
      name: "chromium",
      testMatch: /.*\.spec\.ts$/,
      dependencies: ["anmelden"],
    },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `${BASE_URL}/login`,
    timeout: 120_000,
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      DATABASE_URL: e2eDatabaseUrl(),
      AUTH_ENCRYPTION_KEY: E2E_AUTH_ENCRYPTION_KEY,
      W3W_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
