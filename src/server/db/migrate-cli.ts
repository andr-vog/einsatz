import { maintenanceDatabase } from "./database-urls";
import { grantRuntimeAccess, migrate } from "./migrations";
import { openDb } from "./pg";

async function main() {
  const { url, runtimeRole } = maintenanceDatabase(process.env);
  const db = openDb(url);
  try {
    await migrate(db);
    if (runtimeRole) await grantRuntimeAccess(db, runtimeRole);
  } finally {
    await db.close();
  }
  console.log(
    runtimeRole
      ? `Migrationen angewandt; Laufzeit-Rolle „${runtimeRole}“ darf Daten lesen und schreiben.`
      : "Migrationen angewandt.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
