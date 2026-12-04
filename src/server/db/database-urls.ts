/**
 * Mit welcher Verbindung Migration und Backup laufen. Ohne
 * `MIGRATION_DATABASE_URL` mit `DATABASE_URL` wie bisher. Mit ihr laufen sie
 * als Eigentümer des Schemas, und die App nutzt `DATABASE_URL` mit einer
 * eigenen Laufzeit-Rolle ohne Rechte am Schema; dieser Rolle gibt die
 * Migration danach Lese- und Schreibrechte (`runtimeRole`).
 */
export function maintenanceDatabase(env: Record<string, string | undefined>): {
  url: string;
  runtimeRole: string | null;
} {
  const runtime = env.DATABASE_URL;
  if (!runtime) throw new Error("DATABASE_URL ist nicht gesetzt.");
  const owner = env.MIGRATION_DATABASE_URL || runtime;
  const runtimeUser = decodeURIComponent(new URL(runtime).username);
  const ownerUser = decodeURIComponent(new URL(owner).username);
  return {
    url: owner,
    runtimeRole: runtimeUser && runtimeUser !== ownerUser ? runtimeUser : null,
  };
}
