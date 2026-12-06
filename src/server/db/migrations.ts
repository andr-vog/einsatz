import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./db";

const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "migrations",
);

export function loadMigrations(): { name: string; sql: string }[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(join(migrationsDir, name), "utf8"),
    }));
}

/** Wendet alle noch nicht angewandten Migrationen der Reihe nach an (idempotent). */
export async function migrate(
  db: Db,
  migrations = loadMigrations(),
): Promise<void> {
  await db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name       text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const { rows } = await db.query<{ name: string }>(
    "SELECT name FROM schema_migrations",
  );
  const applied = new Set(rows.map((r) => r.name));

  for (const migration of migrations) {
    if (applied.has(migration.name)) continue;
    // DDL und Buchung laufen gemeinsam in einer Transaktion, damit keine
    // Migration angewandt, aber unregistriert zurückbleibt (Abbruch dazwischen).
    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1)", [
        migration.name,
      ]);
    });
  }
}

/**
 * Gibt der Laufzeit-Rolle Lese- und Schreibrechte auf alle Tabellen und
 * Sequenzen, aber keine am Schema: Sie kann Daten ändern, aber keine Tabelle
 * anlegen, löschen oder einen Schutz-Trigger entfernen. `schema_migrations`
 * bleibt ihr verschlossen: Sonst könnte sie Migrationen erneut auslösen. Läuft nach jeder
 * Migration, damit auch neue Tabellen erfasst sind (idempotent). Löschen
 * darf sie nur Übungen, über `delete_exercise()`.
 */
export async function grantRuntimeAccess(db: Db, role: string): Promise<void> {
  assertRoleName(role, "die Laufzeit");
  await db.exec(
    `GRANT USAGE ON SCHEMA public TO ${role};
     GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role};
     GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role};
     REVOKE ALL ON schema_migrations FROM ${role};
     GRANT EXECUTE ON FUNCTION delete_exercise(uuid) TO ${role};`,
  );
}

/**
 * Gibt der Rolle des Patientenmoduls (Spezifikation 20, Voraussetzung 3)
 * Lesen, Anlegen und Ändern im Schema `patient`, aber kein Löschen, kein
 * Ändern am Lesezugriffs-Protokoll, an Werten, Nachträgen und PDF/A und kein
 * Recht am Schema und an `public`. Gelöscht wird nur nach Ablauf der
 * Aufbewahrung, über `patient.purge_expired()`, das als Eigentümer läuft,
 * und mit einer Übung über `patient.purge_exercise()`.
 * Läuft wie {@link grantRuntimeAccess} nach jeder Migration (idempotent).
 */
export async function grantPatientAccess(db: Db, role: string): Promise<void> {
  assertRoleName(role, "das Patientenprotokoll");
  await db.exec(
    `GRANT USAGE ON SCHEMA patient TO ${role};
     GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA patient TO ${role};
     GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA patient TO ${role};
     REVOKE UPDATE ON patient.read_log, patient.record_values,
       patient.record_addenda, patient.record_archives FROM ${role};
     GRANT EXECUTE ON FUNCTION patient.purge_expired() TO ${role};
     GRANT EXECUTE ON FUNCTION patient.purge_exercise(uuid) TO ${role};`,
  );
}

function assertRoleName(role: string, purpose: string): void {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) {
    throw new Error(`Ungültiger Rollenname für ${purpose}: „${role}“.`);
  }
}
