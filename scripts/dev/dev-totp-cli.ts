import { getDb } from "@/server/db/pg";
import {
  assertDevDatabase,
  devAccount,
  devSeedConfig,
  devTotpCode,
} from "./dev-seed";

/**
 * `npm run dev:totp [konto]` (admin, fuehrung; Standard admin): gibt den
 * TOTP-Code aus, den die Anmeldung des Testkontos jetzt annimmt, und sonst
 * nichts, damit er sich per `$(npm run -s dev:totp)` übernehmen lässt.
 */
async function main() {
  let config: ReturnType<typeof devSeedConfig>;
  let account: ReturnType<typeof devAccount>;
  try {
    assertDevDatabase(process.env);
    config = devSeedConfig(process.env);
    account = devAccount(process.argv[2]?.trim() || "admin");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
  const db = getDb();
  try {
    console.log(await devTotpCode(db, account.key, config.totpSecret));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
