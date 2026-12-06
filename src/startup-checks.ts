import { accessSync, constants, mkdirSync } from "node:fs";
import { authEncryptionKey } from "@/server/auth/secret-box";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { databaseTlsFindings } from "@/server/db/database-tls";
import {
  assertSeparatePatientRole,
  maintenanceDatabase,
} from "@/server/db/database-urls";
import { getDb } from "@/server/db/pg";
import { type RoleRights, roleRights } from "@/server/db/role-rights";
import { trustedProxyHops } from "@/server/http/client-ip";
import { mailProblem } from "@/server/mail/smtp-config";
import { patientKeyDir } from "@/server/patient-records/key-store";
import { getPatientDb } from "@/server/patient-records/patient-db";
import { loadServiceKeys } from "@/server/settings/service-keys";
import {
  plainTraccarWarning,
  traccarConfig,
} from "@/server/traccar/traccar-config";
import { what3wordsProblem } from "@/server/what3words/what3words-service";

/**
 * Stops the server in production without a valid AUTH_ENCRYPTION_KEY, rather
 * than letting the first TOTP setup fail.
 */
export function refuseToStartWithoutAuthKey() {
  try {
    authEncryptionKey();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Stops the server on a malformed WEBAUTHN_RP_ID or WEBAUTHN_ORIGINS, rather
 * than letting the login page fail; without them passkeys are only off, so
 * that just warns.
 */
export function checkPasskeySettings() {
  try {
    if (!webauthnConfig()) {
      console.warn("WEBAUTHN_RP_ID fehlt; die Anmeldung per Passkey ist aus.");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Stops the server on a malformed TRUSTED_PROXY_HOPS, rather than letting
 * every login fail.
 */
export function checkProxySettings() {
  try {
    trustedProxyHops();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Loads the keys for external services stored in the Einstellungen, before
 * What3Words and Traccar look for them. Without the database the server
 * still starts: the environment then holds the only keys until an admin
 * opens the Einstellungen, which loads them again. The log names only the
 * error code, never a message that might carry a connection string.
 */
export async function loadStoredServiceKeys(): Promise<void> {
  try {
    await loadServiceKeys(getDb());
  } catch (error) {
    const code =
      (error as { code?: unknown })?.code ??
      (error instanceof Error ? error.name : "Unbekannt");
    console.warn(
      `Schlüssel aus den Einstellungen nicht geladen (${String(code)}); es gelten nur die Umgebungsvariablen, bis jemand die Einstellungen öffnet.`,
    );
  }
}

/**
 * Warns when What3Words is not set up. This does not stop the server: everything but What3Words works without a key.
 */
export function warnWithoutWhat3Words() {
  const problem = what3wordsProblem();
  if (problem) console.warn(problem);
}

/**
 * Warns about half an SMTP configuration. This does not stop the server:
 * only the mailing of the archive stays off, and admins see why.
 */
export function warnAboutBrokenMail() {
  const problem = mailProblem();
  if (problem) console.warn(problem);
}

/**
 * Warns in production about a Traccar reached over http://. A broken
 * configuration is left to the Traccar start, which reports it to admins.
 */
export function warnAboutPlainTraccar() {
  if (process.env.NODE_ENV !== "production") return;
  let config: ReturnType<typeof traccarConfig>;
  try {
    config = traccarConfig();
  } catch {
    return;
  }
  const warning = config && plainTraccarWarning(config);
  if (warning) console.warn(warning);
}

/**
 * Warns in production without PROXY_SECRET: then any container in the same
 * Docker network that reaches the app directly can pick its address in
 * X-Forwarded-For and slip past the limits per address.
 */
export function warnWithoutProxySecret() {
  if (process.env.NODE_ENV !== "production" || process.env.PROXY_SECRET) {
    return;
  }
  console.warn(
    "PROXY_SECRET fehlt: Wer die App am Proxy vorbei erreicht, kann seine Adresse per X-Forwarded-For frei wählen und so die Limits je Adresse umgehen. Ein Geheimnis setzen und im Proxy als Header X-Einsatz-Proxy mitschicken (siehe README).",
  );
}

/**
 * Warns in production about a database reached without TLS over the network:
 * without `sslmode` in the URL, `pg` talks in the clear, and any container in
 * the same Docker network could read passwords hashes and ETB along. The
 * machine itself (localhost, Unix socket) is fine. The URL itself, which holds
 * a password, is never logged. With the Patientenprotokoll set up, TLS is
 * required and {@link refuseInvalidPatientSettings} decides.
 */
export function warnAboutPlainDatabase() {
  if (process.env.PATIENT_DATABASE_URL) return;
  for (const warning of databaseTlsFindings(process.env).warnings) {
    console.warn(warning);
  }
}

/**
 * Warns in production when the server's own environment holds the owner's
 * URL: then whoever takes over the app holds the owner's access too, and the
 * runtime role's missing rights at the schema protect nothing. Migration and
 * backup run as services of their own in compose.prod.yaml, so the server
 * need not know it.
 */
export function warnAboutOwnerUrl() {
  if (
    process.env.NODE_ENV !== "production" ||
    !process.env.MIGRATION_DATABASE_URL
  ) {
    return;
  }
  console.warn(
    "MIGRATION_DATABASE_URL steht in der Umgebung des Servers: Wer die App übernimmt, hat damit auch den Zugang des Eigentümers der Datenbank und kann Tabellen ändern und Schutz-Trigger entfernen. compose.prod.yaml startet Migration und Sicherung als eigene Dienste; der Server braucht die URL dann nicht (siehe README, „Betrieb“).",
  );
}

/**
 * Stops the server when the Patientenprotokoll is set up (PATIENT_DATABASE_URL)
 * but its separation does not hold: a runtime and a patient role of their own
 * on one database (Spezifikation 20, Voraussetzung 3), in production TLS to
 * the database instead of only a warning, and a writable key directory
 * (Voraussetzung 2). Where the server knows the owner's URL, the three roles
 * are compared as the migration does; that none of the server's two roles is
 * the owner, {@link refuseUnseparatedRoles} asks the database.
 */
export function refuseInvalidPatientSettings() {
  if (!process.env.PATIENT_DATABASE_URL) return;
  try {
    if (process.env.MIGRATION_DATABASE_URL) maintenanceDatabase(process.env);
    else assertSeparatePatientRole(process.env);
    const { refusal, warnings } = databaseTlsFindings(process.env);
    if (refusal) throw new Error(refusal);
    for (const warning of warnings) console.warn(warning);
    const keys = patientKeyDir();
    try {
      mkdirSync(keys, { recursive: true, mode: 0o700 });
      accessSync(keys, constants.W_OK);
    } catch {
      throw new Error(
        `PATIENT_KEY_DIR (${keys}) ist kein beschreibbares Verzeichnis; dort liegen die Schlüssel der Patientenprotokolle.`,
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/** Was an den Rechten einer der beiden Rollen der App nicht stimmt. */
function roleProblem(
  name: "DATABASE_URL" | "PATIENT_DATABASE_URL",
  rights: RoleRights,
): string | null {
  const role = `${name}: Die Rolle „${rights.role}“`;
  if (rights.superuser) {
    return `${role} ist Superuser; bei ihr prüft die Datenbank kein Recht.`;
  }
  if (rights.owner) {
    return `${role} ist Eigentümer der Datenbank, eines Schemas oder von Tabellen und Funktionen darin, oder sie gehört einer solchen Rolle an; sie könnte Tabellen ändern und Schutz-Trigger entfernen.`;
  }
  if (name === "DATABASE_URL" && rights.patientSchema) {
    return `${role} kommt an das Schema „patient“, selbst oder über eine Rolle, der sie angehört; damit läse die ganze App Patientenprotokolle, nicht nur das Patientenmodul.`;
  }
  return null;
}

/** Warum die Rollen der App nicht getrennt sind, so wie die Datenbank es zeigt. */
async function unseparatedRoles(): Promise<string | null> {
  let runtime: RoleRights;
  let patient: RoleRights;
  try {
    runtime = await roleRights(getDb());
    patient = await roleRights(getPatientDb());
  } catch (error) {
    return `Die Rollen der Datenbank ließen sich nicht prüfen (${error instanceof Error ? error.message : error}). Mit Patientenprotokoll startet die App nur, wenn die Datenbank die Trennung der Rollen bestätigt.`;
  }
  const problems = [
    roleProblem("DATABASE_URL", runtime),
    roleProblem("PATIENT_DATABASE_URL", patient),
  ].filter((problem) => problem !== null);
  if (problems.length === 0) return null;
  return [
    ...problems,
    "Mit Patientenprotokoll braucht die App zwei eigene Rollen ohne Rechte des Eigentümers, und an das Schema „patient“ kommt nur die Rolle aus PATIENT_DATABASE_URL. Eigentümer ist allein die Rolle aus MIGRATION_DATABASE_URL, die nur Migration und Sicherung nutzen (siehe README, „Betrieb“).",
  ].join("\n");
}

/**
 * Stops the server when the Patientenprotokoll is set up (PATIENT_DATABASE_URL)
 * but the database itself shows that the roles are not separated
 * (Spezifikation 20, Voraussetzung 3): the runtime or the patient role is a
 * superuser or could act as owner of the schema, or the runtime role reaches
 * the schema `patient`. The URLs only name roles, and the server need not
 * know the owner's URL; what a role may do is in the catalog. Also stops when
 * the database cannot be asked: with Patientenprotokolle the server only
 * runs on a separation it has seen.
 */
export async function refuseUnseparatedRoles(): Promise<void> {
  if (!process.env.PATIENT_DATABASE_URL) return;
  const refusal = await unseparatedRoles();
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }
}
