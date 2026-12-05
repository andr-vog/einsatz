/**
 * Mit welcher Verbindung Migration und Backup laufen. Ohne
 * `MIGRATION_DATABASE_URL` mit `DATABASE_URL` wie bisher. Mit ihr laufen sie
 * als Eigentümer des Schemas, und die App nutzt `DATABASE_URL` mit einer
 * eigenen Laufzeit-Rolle ohne Rechte am Schema; dieser Rolle gibt die
 * Migration danach Lese- und Schreibrechte (`runtimeRole`).
 *
 * `PATIENT_DATABASE_URL` nennt die Rolle des Patientenprotokolls
 * (`patientRole`, Spezifikation 20, Voraussetzung 3): Nur sie kommt an das
 * Schema `patient`, die Laufzeit-Rolle nicht. Das geht nur mit getrenntem
 * Eigentümer und getrennter Laufzeit-Rolle, sonst könnte die App als
 * Eigentümer ohnehin alles lesen.
 */
export function maintenanceDatabase(env: Record<string, string | undefined>): {
  url: string;
  runtimeRole: string | null;
  patientRole: string | null;
} {
  const runtime = env.DATABASE_URL;
  if (!runtime) throw new Error("DATABASE_URL ist nicht gesetzt.");
  const owner = env.MIGRATION_DATABASE_URL || runtime;
  const runtimeUrl = new URL(runtime);
  const ownerUrl = new URL(owner);
  // Wer nur DATABASE_URL umbiegt (etwa für eine Probe-Wiederherstellung),
  // soll nicht unbemerkt in der Datenbank aus MIGRATION_DATABASE_URL landen.
  assertSameDatabase(
    runtimeUrl,
    ownerUrl,
    "DATABASE_URL und MIGRATION_DATABASE_URL",
  );
  const runtimeUser = decodeURIComponent(runtimeUrl.username);
  const ownerUser = decodeURIComponent(ownerUrl.username);
  const runtimeRole =
    runtimeUser && runtimeUser !== ownerUser ? runtimeUser : null;
  return {
    url: owner,
    runtimeRole,
    patientRole: patientRoleOf(env, runtimeUrl, ownerUser, runtimeRole),
  };
}

function patientRoleOf(
  env: Record<string, string | undefined>,
  runtimeUrl: URL,
  ownerUser: string,
  runtimeRole: string | null,
): string | null {
  const patient = env.PATIENT_DATABASE_URL;
  if (!patient) return null;
  if (!runtimeRole) {
    throw new Error(
      "PATIENT_DATABASE_URL braucht MIGRATION_DATABASE_URL und eine eigene Laufzeit-Rolle in DATABASE_URL; sonst liest die App als Eigentümer auch die Patientenprotokolle.",
    );
  }
  const patientUrl = new URL(patient);
  assertSameDatabase(
    runtimeUrl,
    patientUrl,
    "DATABASE_URL und PATIENT_DATABASE_URL",
  );
  const patientUser = decodeURIComponent(patientUrl.username);
  if (
    !patientUser ||
    patientUser === runtimeRole ||
    patientUser === ownerUser
  ) {
    throw new Error(
      "PATIENT_DATABASE_URL braucht eine eigene Rolle, verschieden von Laufzeit-Rolle und Eigentümer.",
    );
  }
  return patientUser;
}

/**
 * Was die App von der Trennung sieht, wenn sie die URL des Eigentümers nicht
 * kennt, weil Migration und Sicherung als eigene Dienste laufen:
 * `DATABASE_URL` und `PATIENT_DATABASE_URL` nennen zwei Rollen auf derselben
 * Datenbank. Dass keine von beiden Eigentümer ist, sagen die URLs nicht; das
 * zeigt erst die Datenbank selbst (`roleRights`).
 */
export function assertSeparatePatientRole(
  env: Record<string, string | undefined>,
): void {
  const runtime = env.DATABASE_URL;
  if (!runtime) throw new Error("DATABASE_URL ist nicht gesetzt.");
  const patient = env.PATIENT_DATABASE_URL;
  if (!patient) return;
  const runtimeUrl = new URL(runtime);
  const patientUrl = new URL(patient);
  assertSameDatabase(
    runtimeUrl,
    patientUrl,
    "DATABASE_URL und PATIENT_DATABASE_URL",
  );
  const patientUser = decodeURIComponent(patientUrl.username);
  if (!patientUser || patientUser === decodeURIComponent(runtimeUrl.username)) {
    throw new Error(
      "PATIENT_DATABASE_URL braucht eine eigene Rolle, verschieden von der Laufzeit-Rolle in DATABASE_URL.",
    );
  }
}

function assertSameDatabase(a: URL, b: URL, names: string): void {
  if (a.host !== b.host || a.pathname !== b.pathname) {
    throw new Error(
      `${names} müssen auf dieselbe Datenbank zeigen (Host, Port, Name).`,
    );
  }
}
