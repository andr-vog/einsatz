import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** v2: mit Kontext (AAD) und festem 16-Byte-Tag; v1 (ohne) gilt nicht mehr. */
const VERSION = "v2";

/** Nur außerhalb der Produktion, wenn AUTH_ENCRYPTION_KEY fehlt. */
const DEVELOPMENT_KEY = createHash("sha256")
  .update("einsatz-entwicklung-nicht-fuer-produktion")
  .digest();

let warnedAboutDevelopmentKey = false;

/**
 * Der Schlüssel für Geheimnisse wie das TOTP-Geheimnis: `AUTH_ENCRYPTION_KEY`,
 * 32 Byte in Base64. In Produktion Pflicht; außerhalb gilt ohne ihn ein fester
 * Entwicklungsschlüssel. Geht der Schlüssel verloren, lässt sich nichts mehr
 * entschlüsseln, was mit ihm verschlüsselt wurde.
 */
export function authEncryptionKey(): Buffer {
  const configured = process.env.AUTH_ENCRYPTION_KEY ?? "";
  if (!configured) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "AUTH_ENCRYPTION_KEY fehlt; ohne ihn startet die Anwendung in Produktion nicht (erzeugen mit: openssl rand -base64 32).",
      );
    }
    if (!warnedAboutDevelopmentKey) {
      warnedAboutDevelopmentKey = true;
      console.warn(
        "AUTH_ENCRYPTION_KEY fehlt; es gilt ein fester Entwicklungsschlüssel, nie in Produktion verwenden.",
      );
    }
    return DEVELOPMENT_KEY;
  }
  const key = Buffer.from(configured, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(
      "AUTH_ENCRYPTION_KEY muss 32 Byte in Base64 sein (erzeugen mit: openssl rand -base64 32).",
    );
  }
  return key;
}

/**
 * Verschlüsselt mit AES-256-GCM; das Ergebnis trägt seine Formatversion.
 * `context` (Spalte und Nutzer-ID) geht als zusätzliche authentisierte
 * Angabe ein: Wer Schreibzugriff auf die Datenbank hat, kann ein Geheimnis
 * nicht in eine andere Zeile oder Spalte kopieren, es ließe sich dort nicht
 * mehr öffnen.
 */
export function sealSecret(plain: string, context: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", authEncryptionKey(), iv, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(Buffer.from(context, "utf8"));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === "string" ? part : part.toString("base64")))
    .join(":");
}

/**
 * Entschlüsselt, was {@link sealSecret} mit demselben `context` verschlüsselt
 * hat; wirft bei Manipulation, anderem Kontext oder verkürztem Tag.
 */
export function openSecret(sealed: string, context: string): string {
  const [version, iv, tag, data] = sealed.split(":");
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new Error("Unbekanntes Format eines verschlüsselten Geheimnisses.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    authEncryptionKey(),
    Buffer.from(iv, "base64"),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/**
 * Ein eigener Schlüssel für einen Zweck (etwa die Hashes der
 * Wiederherstellungscodes), per HKDF aus `AUTH_ENCRYPTION_KEY` abgeleitet:
 * So dient derselbe Schlüssel nie zwei Verfahren.
 */
export function derivedKey(purpose: string): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      authEncryptionKey(),
      Buffer.alloc(0),
      purpose,
      KEY_BYTES,
    ),
  );
}
