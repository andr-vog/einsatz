/**
 * Was die Datenbank-URLs der Umgebung an TLS verlangen. Die App wendet die
 * Regel beim Start auf ihre URLs an, die Migration auf die des Eigentümers
 * (`MIGRATION_DATABASE_URL`), die als eigener Dienst nur sie kennt. Eine URL
 * selbst steht nie in einer Meldung: Sie enthält ein Passwort.
 */

type Env = Record<string, string | undefined>;

const DATABASE_URL_NAMES = [
  "DATABASE_URL",
  "MIGRATION_DATABASE_URL",
  "PATIENT_DATABASE_URL",
] as const;

/** sslmode-Werte, mit denen `pg` die Verbindung per TLS aufbaut. */
const TLS_MODES = new Set(["require", "verify-ca", "verify-full", "no-verify"]);

function urlOf(env: Env, name: string): URL | null {
  try {
    return new URL(env[name] ?? "");
  } catch {
    return null;
  }
}

/**
 * Welche Datenbank-URLs ohne TLS über das Netz gehen. Die Maschine selbst
 * (localhost, Unix-Socket) gilt als sicher.
 */
function plainDatabaseUrls(env: Env): string[] {
  return DATABASE_URL_NAMES.filter((name) => {
    const url = urlOf(env, name);
    if (!url) return false;
    const host = url.searchParams.get("host") ?? url.hostname;
    const local =
      host === "" ||
      host.startsWith("/") ||
      ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
    return !local && !TLS_MODES.has(url.searchParams.get("sslmode") ?? "");
  });
}

/**
 * Was in Produktion zu den Datenbank-URLs in `env` zu sagen ist.
 *
 * Ohne `sslmode` in der URL spricht `pg` Klartext, und jeder Container im
 * selben Docker-Netz könnte Passwort-Hashes und ETB mitlesen: Das gibt eine
 * Warnung je URL. Mit Patientenprotokoll (`PATIENT_DATABASE_URL`) ist TLS
 * Pflicht (Spezifikation 20): dann eine Weigerung (`refusal`) statt der
 * Warnungen, und eine Warnung, wo eine URL mit `sslmode=no-verify` zwar
 * verschlüsselt, das Zertifikat der Datenbank aber nicht prüft.
 */
export function databaseTlsFindings(env: Env): {
  refusal: string | null;
  warnings: string[];
} {
  if (env.NODE_ENV !== "production") return { refusal: null, warnings: [] };
  const plain = plainDatabaseUrls(env);
  if (!env.PATIENT_DATABASE_URL) {
    return {
      refusal: null,
      warnings: plain.map(
        (name) =>
          `${name} nutzt kein TLS: Die Verbindung zur Datenbank geht unverschlüsselt über das Netz. Mit sslmode=verify-full in der URL und dem CA-Zertifikat (sslrootcert=/etc/einsatz/db-ca/ca.crt in der URL, Datei im Verzeichnis DATABASE_CA_DIR) ist sie verschlüsselt und der Server geprüft.`,
      ),
    };
  }
  if (plain.length > 0) {
    return {
      refusal: `${plain.join(", ")} ohne TLS: Mit Patientenprotokoll ist TLS zur Datenbank Pflicht (sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt in der URL, CA-Datei im Verzeichnis DATABASE_CA_DIR).`,
      warnings: [],
    };
  }
  const unchecked = DATABASE_URL_NAMES.filter(
    (name) => urlOf(env, name)?.searchParams.get("sslmode") === "no-verify",
  );
  return {
    refusal: null,
    warnings:
      unchecked.length > 0
        ? [
            `${unchecked.join(", ")} mit sslmode=no-verify: verschlüsselt, prüft aber das Zertifikat der Datenbank nicht; wer sich im Netz dazwischenschaltet, liest die Patientenprotokolle mit. Besser sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt (CA-Datei im Verzeichnis DATABASE_CA_DIR).`,
          ]
        : [],
  };
}
