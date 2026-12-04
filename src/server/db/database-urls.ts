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
  const runtimeUrl = new URL(runtime);
  const ownerUrl = new URL(owner);
  // Wer nur DATABASE_URL umbiegt (etwa für eine Probe-Wiederherstellung),
  // soll nicht unbemerkt in der Datenbank aus MIGRATION_DATABASE_URL landen.
  if (
    runtimeUrl.host !== ownerUrl.host ||
    runtimeUrl.pathname !== ownerUrl.pathname
  ) {
    throw new Error(
      "DATABASE_URL und MIGRATION_DATABASE_URL müssen auf dieselbe Datenbank zeigen (Host, Port, Name).",
    );
  }
  const runtimeUser = decodeURIComponent(runtimeUrl.username);
  const ownerUser = decodeURIComponent(ownerUrl.username);
  return {
    url: owner,
    runtimeRole: runtimeUser && runtimeUser !== ownerUser ? runtimeUser : null,
  };
}
