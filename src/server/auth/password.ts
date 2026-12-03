import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import bcrypt from "bcryptjs";
import { bcryptCompare, bcryptHash } from "@/server/auth/bcrypt-worker";
import { ValidationError } from "@/server/validation";

export const MIN_PASSWORD_LENGTH = 12;

/** bcrypt liest nur die ersten 72 Byte; alles danach würde stillschweigend ignoriert. */
const MAX_PASSWORD_BYTES = 72;

/** bcrypt-Kostenfaktor für den interaktiven Login (aktuelle Empfehlung). Ein
 *  Ort für echte Hashes und den Dummy-Hash, damit die Zeit-Angleichung stimmt. */
const BCRYPT_COST = 12;

/** Vorberechneter Hash, gegen den bei unbekanntem Nutzer verglichen wird, damit
 *  die Antwortzeit keinen Rückschluss auf existierende Nutzernamen erlaubt. */
export const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  "s2-timing-equalizer",
  BCRYPT_COST,
);

/**
 * Passwörter ab 12 Zeichen aus Listen geleakter Passwörter, klein
 * geschrieben, eines je Zeile: SecLists (MIT-Lizenz, Daniel Miessler)
 * `Passwords/Common-Credentials/` – `100k-most-used-passwords-NCSC.txt`,
 * `Pwdb_top-1000000.txt` und `xato-net-10-million-passwords-1000000.txt` –
 * plus einige deutsche und einsatztypische. Kürzere weist schon die
 * Mindestlänge ab. Relativ zum Arbeitsverzeichnis, weil Next.js die Datei
 * nicht mit in seine Bündel packt (im Image liegt `src/` unter `/app`).
 */
const COMMON_PASSWORDS_FILE = join(
  process.cwd(),
  "src/server/auth/common-passwords.txt.gz",
);

let commonPasswords: Set<string> | undefined;

/** Ob das Passwort in einer Liste geleakter Passwörter steht; ohne Rücksicht auf Groß- und Kleinschreibung. */
export function isCommonPassword(password: string): boolean {
  commonPasswords ??= new Set(
    gunzipSync(readFileSync(COMMON_PASSWORDS_FILE))
      .toString("utf8")
      .split("\n"),
  );
  return commonPasswords.has(password.toLowerCase());
}

/** Gilt überall, wo ein Passwort gesetzt wird; `hashPassword` prüft nicht selbst. */
export function assertPasswordPolicy(password: string, username: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(
      `Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben.`,
    );
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new ValidationError(
      `Das Passwort darf höchstens ${MAX_PASSWORD_BYTES} Byte lang sein (Umlaute zählen doppelt).`,
    );
  }
  if (password.toLowerCase() === username.toLowerCase()) {
    throw new ValidationError(
      "Das Passwort darf nicht dem Nutzernamen gleichen.",
    );
  }
  if (isCommonPassword(password)) {
    throw new ValidationError(
      "Dieses Passwort steht in Listen geleakter Passwörter. Bitte ein anderes wählen.",
    );
  }
}

/** Rechnet in einem Worker-Thread: Die Event-Loop bleibt für die Live-Lage frei. */
export async function hashPassword(password: string): Promise<string> {
  return bcryptHash(password, BCRYPT_COST);
}

/** Prüft in einem Worker-Thread, wie {@link hashPassword}. */
export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcryptCompare(password, hash);
}
