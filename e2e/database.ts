/** Die Datenbank der Browsertests; jeder Lauf von `npm run e2e` legt sie neu an. */
export const E2E_DATABASE_NAME = "einsatz_e2e";

/** Der Wegwerf-Postgres der Tests (`compose.test.yaml`), wie in `src/test/db.ts`. */
export function serverUrl(): string {
  return (
    process.env.TEST_DATABASE_URL ??
    "postgres://einsatz:einsatz@localhost:5437/postgres"
  );
}

export function e2eDatabaseUrl(): string {
  const url = new URL(serverUrl());
  url.pathname = `/${E2E_DATABASE_NAME}`;
  return url.toString();
}

/**
 * Fester Schlüssel für Server und Testdaten der Browsertests: Das TOTP-
 * Geheimnis, das `prepare.ts` verschlüsselt ablegt, muss der Server lesen.
 */
export const E2E_AUTH_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
