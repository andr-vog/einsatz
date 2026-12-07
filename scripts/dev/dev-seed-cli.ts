import { getDb } from "@/server/db/pg";
import {
  assertDevDatabase,
  DEV_ACCOUNTS,
  DEV_HELFER,
  devSeed,
  devSeedConfig,
} from "./dev-seed";

/** `npm run dev:seed`: Testkonten und Testdaten, nur für die lokale Entwicklung. */
async function main() {
  let config: ReturnType<typeof devSeedConfig>;
  try {
    assertDevDatabase(process.env);
    config = devSeedConfig(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
  const db = getDb();
  try {
    for (const line of await devSeed(db, config)) console.log(line);
    console.log(
      `Testkonten (Passwort aus DEV_SEED_PASSWORD): ${[...DEV_ACCOUNTS.map((a) => a.username), DEV_HELFER.username].join(", ")}. TOTP-Code: npm run dev:totp [admin|fuehrung]`,
    );
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
