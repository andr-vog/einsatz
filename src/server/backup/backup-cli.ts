import { join } from "node:path";
import { maintenanceDatabase } from "@/server/db/database-urls";
import { openDb } from "@/server/db/pg";
import {
  BackupError,
  createBackup,
  listBackups,
  restoreBackup,
  verifyBackup,
} from "./backup";

/**
 * Sicherung auf der Kommandozeile, im Container:
 *
 *   npm run backup                      Sicherung anlegen, alte aufräumen
 *   npm run backup -- list              Sicherungen auflisten
 *   npm run backup -- verify [name]     Sicherung prüfen (ohne Name: neueste)
 *   npm run backup -- restore <name> --ja
 *                                       in eine LEERE Datenbank zurückspielen
 */
const USAGE =
  "Aufruf: npm run backup [-- list | verify [name] | restore <name> --ja]";

const backupDir =
  process.env.BACKUP_DIR ?? join(process.cwd(), "data", "backups");
const uploadsDir =
  process.env.UPLOADS_DIR ?? join(process.cwd(), "data", "uploads");
const keep = Number(process.env.BACKUP_KEEP ?? "14");

/**
 * Sichern und Zurückspielen laufen als Eigentümer des Schemas
 * (`MIGRATION_DATABASE_URL`, sonst `DATABASE_URL`): Zurückspielen legt
 * Tabellen neu an, das darf die Laufzeit-Rolle nicht.
 */
function databaseUrl(): string {
  if (!process.env.DATABASE_URL) throw new BackupError("DATABASE_URL fehlt.");
  return maintenanceDatabase(process.env).url;
}

async function named(name: string | undefined): Promise<string> {
  const all = await listBackups(backupDir);
  const chosen = name ?? all.at(-1);
  if (!chosen) throw new BackupError(`Keine Sicherung in ${backupDir}.`);
  if (!all.includes(chosen)) {
    throw new BackupError(`Keine Sicherung „${chosen}“ in ${backupDir}.`);
  }
  return join(backupDir, chosen);
}

async function main(): Promise<void> {
  const [command = "create", arg, confirm] = process.argv.slice(2);
  if (command === "list") {
    const all = await listBackups(backupDir);
    console.log(
      all.length > 0 ? all.join("\n") : `Keine Sicherung in ${backupDir}.`,
    );
    return;
  }
  if (command === "verify") {
    const dir = await named(arg);
    const manifest = await verifyBackup(dir);
    console.log(
      `In Ordnung: ${dir} (erstellt ${manifest.erstellt}, Migration ${manifest.migration ?? "–"})`,
    );
    return;
  }
  const db = openDb(databaseUrl());
  try {
    if (command === "create") {
      const dir = await createBackup({
        db,
        databaseUrl: databaseUrl(),
        uploadsDir,
        backupDir,
        keep,
      });
      console.log(`Sicherung angelegt: ${dir}`);
      return;
    }
    if (command === "restore") {
      if (!arg || confirm !== "--ja") {
        throw new BackupError(
          "Zurückspielen nur mit Namen und Bestätigung: npm run backup -- restore <name> --ja",
        );
      }
      const manifest = await restoreBackup({
        dir: await named(arg),
        db,
        databaseUrl: databaseUrl(),
        uploadsDir,
      });
      console.log(
        `Zurückgespielt: Stand ${manifest.erstellt}. Beim nächsten Start bringt die App die Datenbank per Migration auf den aktuellen Stand.`,
      );
      return;
    }
    throw new BackupError(USAGE);
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  if (error instanceof BackupError) {
    console.error(error.message);
    process.exit(1);
  }
  console.error(error);
  process.exit(1);
});
