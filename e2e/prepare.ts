import { migrate } from "@/server/db/migrations";
import { openDb } from "@/server/db/pg";
import { devSeed, devSeedConfig } from "../scripts/dev/dev-seed";
import {
  E2E_AUTH_ENCRYPTION_KEY,
  E2E_DATABASE_NAME,
  e2eDatabaseUrl,
  serverUrl,
} from "./database";

/**
 * `npm run e2e` legt vor den Browsertests eine frische Datenbank an,
 * migriert sie und richtet die Testkonten ein (wie `npm run dev:seed`). Sie
 * liegt auf dem Wegwerf-Postgres der Vitest-Tests (`compose.test.yaml`).
 */
async function main() {
  process.env.AUTH_ENCRYPTION_KEY = E2E_AUTH_ENCRYPTION_KEY;
  const server = openDb(serverUrl());
  try {
    await server.query(
      `DROP DATABASE IF EXISTS ${E2E_DATABASE_NAME} WITH (FORCE)`,
    );
    await server.query(`CREATE DATABASE ${E2E_DATABASE_NAME}`);
  } finally {
    await server.close();
  }
  const db = openDb(e2eDatabaseUrl());
  try {
    await migrate(db);
    for (const line of await devSeed(db, devSeedConfig(process.env))) {
      console.log(line);
    }
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
