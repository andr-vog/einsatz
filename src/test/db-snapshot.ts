import { readdirSync } from "node:fs";
import type { Db } from "@/server/db/db";

/**
 * Jede Zeile jeder Tabelle der Schemas `public` und `patient` außer
 * `schema_migrations`, je Tabelle geordnet: Zwei gleiche Schnappschüsse
 * heißen, dass nichts gespeichert, geändert oder gelöscht wurde. Tabellen
 * des Schemas `patient` stehen als `patient.<Tabelle>`.
 */
export async function snapshotDb(db: Db): Promise<Record<string, unknown[]>> {
  const { rows: tables } = await db.query<{ schema: string; name: string }>(
    `SELECT table_schema AS schema, table_name AS name
       FROM information_schema.tables
      WHERE table_schema IN ('public', 'patient') AND table_type = 'BASE TABLE'
        AND table_name <> 'schema_migrations'
      ORDER BY table_schema DESC, table_name`,
  );
  const snapshot: Record<string, unknown[]> = {};
  for (const { schema, name } of tables) {
    const { rows } = await db.query<{ row: unknown }>(
      `SELECT to_jsonb(t) AS row FROM "${schema}"."${name}" t ORDER BY 1`,
    );
    snapshot[schema === "public" ? name : `${schema}.${name}`] = rows.map(
      ({ row }) => row,
    );
  }
  return snapshot;
}

/** {@link snapshotDb} and every file and directory under `uploadsDir`. */
export async function snapshotDbAndUploads(db: Db, uploadsDir: string) {
  return {
    tables: await snapshotDb(db),
    uploads: readdirSync(uploadsDir, {
      recursive: true,
      encoding: "utf8",
    }).toSorted(),
  };
}
