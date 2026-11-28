import { getDb } from "@/server/db/pg";
import { ValidationError } from "@/server/validation";
import { unlockAccountByName } from "./account-lock";

/** Notfall: `npm run user:unlock -- <nutzername>` hebt eine Kontosperre auf. */
async function main() {
  const username = process.argv[2]?.trim();
  if (!username) {
    console.error("Aufruf: npm run user:unlock -- <nutzername>");
    process.exit(2);
  }
  const db = getDb();
  try {
    await unlockAccountByName(db, username);
    console.log(`Sperre von „${username}“ aufgehoben.`);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
