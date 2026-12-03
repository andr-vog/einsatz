import { createHash, randomBytes } from "node:crypto";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { addPasskey, passkeyRegistrationOptions } from "./passkeys";
import type { WebAuthnConfig } from "./webauthn-config";

/** So lange gilt ein Einrichtungslink. */
export const SETUP_LINK_TTL_MS = 24 * 60 * 60_000;

export const SETUP_LINK_INVALID =
  "Dieser Einrichtungslink gilt nicht (mehr). Bitte bei einem Admin einen neuen erfragen.";

/** Wem ein gültiger Einrichtungslink gehört. */
export interface SetupLinkOwner {
  userId: string;
  username: string;
  expiresAt: Date;
}

/**
 * Erzeugt einen Einrichtungslink für ein aktives Konto der Rolle
 * Einsatzleiter mobil: 24 Stunden gültig, einmal nutzbar. Noch offene Links
 * des Kontos verfallen damit. Liefert den Token, der nur hier im Klartext
 * vorkommt.
 */
export async function createSetupLink(
  db: Db,
  userId: unknown,
  actor: string,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  assertUuid(userId);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SETUP_LINK_TTL_MS);
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      username: string;
      role: string;
      active: boolean;
    }>(
      `SELECT username, role, deactivated_at IS NULL AS active
         FROM users WHERE id = $1 FOR UPDATE`,
      [userId],
    );
    const user = rows[0];
    if (!user) throw new ValidationError("Nutzer nicht gefunden.");
    if (user.role !== "einsatzleiter_mobil") {
      throw new ValidationError(
        "Einrichtungslinks gibt es nur für die Rolle Einsatzleiter mobil; alle anderen legen Passkeys auf ihrer Kontoseite an.",
      );
    }
    if (!user.active) {
      throw new ValidationError("Das Konto ist deaktiviert.");
    }
    await tx.query(
      "DELETE FROM passkey_setup_links WHERE user_id = $1 AND used_at IS NULL",
      [userId],
    );
    await tx.query(
      `INSERT INTO passkey_setup_links (token_hash, user_id, created_by, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [hashToken(token), userId, actor, expiresAt],
    );
    await appendSystemLogEntry(tx, {
      kind: "nutzer-einrichtungslink-erzeugt",
      actor,
      text: `Einrichtungslink für „${user.username}“ erzeugt, gültig 24 Stunden`,
    });
  });
  return { token, expiresAt };
}

/** Wem der Link gehört, solange er gilt; sonst null. */
export async function findSetupLink(
  db: Queryable,
  token: unknown,
): Promise<SetupLinkOwner | null> {
  if (typeof token !== "string" || token.length > 100) return null;
  const { rows } = await db.query<{
    user_id: string;
    username: string;
    expires_at: Date;
  }>(
    `SELECT l.user_id, u.username, l.expires_at
       FROM passkey_setup_links AS l JOIN users AS u ON u.id = l.user_id
      WHERE l.token_hash = $1 AND l.used_at IS NULL AND l.expires_at > now()
        AND u.deactivated_at IS NULL AND u.role = 'einsatzleiter_mobil'`,
    [hashToken(token)],
  );
  const row = rows[0];
  return row
    ? {
        userId: row.user_id,
        username: row.username,
        expiresAt: new Date(row.expires_at),
      }
    : null;
}

/** Die Abfrage für das Gerät, solange der Link gilt. */
export async function setupLinkRegistrationOptions(
  db: Queryable,
  token: unknown,
  config: WebAuthnConfig,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const owner = await findSetupLink(db, token);
  if (!owner) throw new ValidationError(SETUP_LINK_INVALID);
  return passkeyRegistrationOptions(
    db,
    { id: owner.userId, username: owner.username },
    config,
  );
}

/**
 * Löst den Link ein: Er gilt danach nicht mehr, und der Passkey ist
 * gespeichert. Scheitert der Passkey, bleibt der Link offen, damit ein
 * zweiter Versuch geht. Liefert das Konto, das sich jetzt anmelden darf.
 */
export async function completeSetupLink(
  db: Db,
  token: unknown,
  name: unknown,
  response: unknown,
  config: WebAuthnConfig,
): Promise<{ id: string; username: string }> {
  const owner = await findSetupLink(db, token);
  if (!owner || typeof token !== "string") {
    throw new ValidationError(SETUP_LINK_INVALID);
  }
  const { rows } = await db.query(
    `UPDATE passkey_setup_links SET used_at = now()
      WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
      RETURNING user_id`,
    [hashToken(token)],
  );
  if (rows.length === 0) throw new ValidationError(SETUP_LINK_INVALID);
  const user = { id: owner.userId, username: owner.username };
  try {
    await addPasskey(db, user, name, response, config);
  } catch (error) {
    await db.query(
      "UPDATE passkey_setup_links SET used_at = NULL WHERE token_hash = $1",
      [hashToken(token)],
    );
    throw error;
  }
  return user;
}

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
