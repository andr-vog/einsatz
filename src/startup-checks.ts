import { accessSync, constants, mkdirSync } from "node:fs";
import { mapTileConfig } from "@/map/tiles";
import { authEncryptionKey } from "@/server/auth/secret-box";
import { webauthnConfig } from "@/server/auth/webauthn-config";
import { maintenanceDatabase } from "@/server/db/database-urls";
import { trustedProxyHops } from "@/server/http/client-ip";
import { patientKeyDir } from "@/server/patient-records/key-store";
import {
  plainTraccarWarning,
  traccarConfig,
} from "@/server/traccar/traccar-config";
import { what3wordsProblem } from "@/server/what3words/what3words-service";

/**
 * Stops the server where the Lagekarte would have no tiles it may load, rather
 * than letting it fail on the first map.
 */
export function refuseToStartWithoutTiles() {
  try {
    mapTileConfig();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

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
 * Warns when What3Words is not set up. Unlike the tiles this does not stop
 * the server: everything but What3Words works without W3W_API_KEY.
 */
export function warnWithoutWhat3Words() {
  const problem = what3wordsProblem();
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

/** sslmode-Werte, mit denen `pg` die Verbindung per TLS aufbaut. */
const TLS_MODES = new Set(["require", "verify-ca", "verify-full", "no-verify"]);

/**
 * Welche der genannten Datenbank-URLs ohne TLS über das Netz gehen. Die
 * Maschine selbst (localhost, Unix-Socket) gilt als sicher.
 */
function plainDatabaseUrls(names: readonly string[]): string[] {
  return names.filter((name) => {
    const raw = process.env[name];
    if (!raw) return false;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    const host = url.searchParams.get("host") ?? url.hostname;
    const local =
      host === "" ||
      host.startsWith("/") ||
      ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
    return !local && !TLS_MODES.has(url.searchParams.get("sslmode") ?? "");
  });
}

/**
 * Warns in production about a database reached without TLS over the network:
 * without `sslmode` in the URL, `pg` talks in the clear, and any container in
 * the same Docker network could read passwords hashes and ETB along. The
 * machine itself (localhost, Unix socket) is fine. The URL itself, which holds
 * a password, is never logged.
 */
export function warnAboutPlainDatabase() {
  if (process.env.NODE_ENV !== "production") return;
  for (const name of plainDatabaseUrls([
    "DATABASE_URL",
    "MIGRATION_DATABASE_URL",
  ])) {
    console.warn(
      `${name} nutzt kein TLS: Die Verbindung zur Datenbank geht unverschlüsselt über das Netz. Mit sslmode=verify-full in der URL und dem CA-Zertifikat (sslrootcert=/etc/einsatz/db-ca/ca.crt in der URL, Datei im Verzeichnis DATABASE_CA_DIR) ist sie verschlüsselt und der Server geprüft.`,
    );
  }
}

const DATABASE_URL_NAMES = [
  "DATABASE_URL",
  "MIGRATION_DATABASE_URL",
  "PATIENT_DATABASE_URL",
] as const;

/** Der TLS-Modus einer Datenbank-URL aus der Umgebung, ohne sie zu loggen. */
function sslModeOf(name: string): string | null {
  try {
    return new URL(process.env[name] ?? "").searchParams.get("sslmode");
  } catch {
    return null;
  }
}

/**
 * Stops the server when the Patientenprotokoll is set up (PATIENT_DATABASE_URL)
 * but its separation does not hold: own owner, runtime and patient role on one
 * database (Spezifikation 20, Voraussetzung 3), in production TLS to the
 * database instead of only a warning, and a writable key directory
 * (Voraussetzung 2).
 */
export function refuseInvalidPatientSettings() {
  if (!process.env.PATIENT_DATABASE_URL) return;
  try {
    maintenanceDatabase(process.env);
    if (process.env.NODE_ENV === "production") {
      const plain = plainDatabaseUrls(DATABASE_URL_NAMES);
      if (plain.length > 0) {
        throw new Error(
          `${plain.join(", ")} ohne TLS: Mit Patientenprotokoll ist TLS zur Datenbank Pflicht (sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt in der URL, CA-Datei im Verzeichnis DATABASE_CA_DIR).`,
        );
      }
      const unchecked = DATABASE_URL_NAMES.filter(
        (name) => sslModeOf(name) === "no-verify",
      );
      if (unchecked.length > 0) {
        console.warn(
          `${unchecked.join(", ")} mit sslmode=no-verify: verschlüsselt, prüft aber das Zertifikat der Datenbank nicht; wer sich im Netz dazwischenschaltet, liest die Patientenprotokolle mit. Besser sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt (CA-Datei im Verzeichnis DATABASE_CA_DIR).`,
        );
      }
    }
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
