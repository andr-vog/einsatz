import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "@/server/db/db";

/**
 * Bekannte Geräte (Security-Audit 2, M2): Ein Browser, in dem sich ein Konto
 * vollständig angemeldet hat, bekommt ein Gerätetoken im Cookie. Für dieses
 * Konto gilt dort die Kontosperre nach Fehlversuchen nicht, die jeder von
 * außen auslösen kann, der den Nutzernamen kennt. Fehlversuche auf dem Gerät
 * zählen stattdessen für das Gerät: Nach {@link MAX_KNOWN_DEVICE_FAILURES}
 * ist es vergessen und unterliegt wieder der Sperre.
 */

/** So lange bleibt ein Gerät ohne Anmeldung bekannt. */
export const KNOWN_DEVICE_TTL_MS = 90 * 24 * 60 * 60_000;

/** Nach so vielen Fehlversuchen auf einem Gerät ist es vergessen. */
export const MAX_KNOWN_DEVICE_FAILURES = 10;

/** Ein neues Gerätetoken, 256 Bit Zufall. */
export const newDeviceToken = (): string =>
  randomBytes(32).toString("base64url");

/** Länger ist kein Token aus {@link newDeviceToken}. */
const MAX_TOKEN_LENGTH = 100;

const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("base64url");

const usable = (token: string | undefined): token is string =>
  typeof token === "string" &&
  token.length > 0 &&
  token.length <= MAX_TOKEN_LENGTH;

/** Ein Gerätetoken aus dem Cookie, wenn es eines sein kann, sonst ein neues. */
export const deviceTokenOrNew = (token: string | undefined): string =>
  usable(token) ? token : newDeviceToken();

/** Merkt das Gerät nach einer vollständigen Anmeldung; Fehlversuche verfallen. */
export async function rememberDevice(
  db: Queryable,
  token: string,
  userId: string,
): Promise<void> {
  await db.query(
    `INSERT INTO known_devices (token_hash, user_id, failures, last_login_at)
     VALUES ($1, $2, 0, now())
     ON CONFLICT (token_hash, user_id)
       DO UPDATE SET failures = 0, last_login_at = now()`,
    [hashToken(token), userId],
  );
}

/** Ob sich `userId` auf dem Gerät mit diesem Token angemeldet hat und es noch gilt. */
export async function isKnownDevice(
  db: Queryable,
  token: string | undefined,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!usable(token)) return false;
  const { rows } = await db.query(
    `SELECT 1 FROM known_devices
      WHERE token_hash = $1 AND user_id = $2
        AND failures < $3 AND last_login_at > $4`,
    [
      hashToken(token),
      userId,
      MAX_KNOWN_DEVICE_FAILURES,
      new Date(now.getTime() - KNOWN_DEVICE_TTL_MS).toISOString(),
    ],
  );
  return rows.length === 1;
}

/** Ein Fehlversuch auf einem bekannten Gerät; beim zehnten ist es vergessen. */
export async function recordDeviceFailure(
  db: Queryable,
  token: string,
  userId: string,
): Promise<void> {
  await db.query(
    `UPDATE known_devices SET failures = failures + 1
      WHERE token_hash = $1 AND user_id = $2`,
    [hashToken(token), userId],
  );
  await db.query(
    `DELETE FROM known_devices
      WHERE token_hash = $1 AND user_id = $2 AND failures >= $3`,
    [hashToken(token), userId, MAX_KNOWN_DEVICE_FAILURES],
  );
}

/**
 * Vergisst alle Geräte eines Kontos, wenn seine Anmeldungen enden
 * (Passwort-Reset, Rollenwechsel, Deaktivieren, 2FA-Reset).
 */
export async function forgetDevicesOfUser(
  db: Queryable,
  userId: string,
): Promise<void> {
  await db.query("DELETE FROM known_devices WHERE user_id = $1", [userId]);
}

/** Räumt Geräte weg, die seit 90 Tagen keine Anmeldung hatten. */
export async function pruneKnownDevices(
  db: Queryable,
  now: Date = new Date(),
): Promise<void> {
  await db.query("DELETE FROM known_devices WHERE last_login_at <= $1", [
    new Date(now.getTime() - KNOWN_DEVICE_TTL_MS).toISOString(),
  ]);
}
