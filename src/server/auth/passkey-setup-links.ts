import { createHash, randomBytes } from "node:crypto";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import {
  addPasskey,
  passkeyRegistrationOptions,
  passkeysRemovedNote,
  removeAllPasskeys,
} from "./passkeys";
import { revokeLoginsOfUser } from "./sessions";
import type { WebAuthnConfig } from "./webauthn-config";

/**
 * So lange gilt ein Einrichtungslink. Kurz, weil ein abgefangener Link ein
 * Konto übernimmt; der Admin übergibt ihn meist direkt als QR-Code.
 */
export const SETUP_LINK_TTL_MS = 4 * 60 * 60_000;
const TTL_HOURS = SETUP_LINK_TTL_MS / (60 * 60_000);

export const SETUP_LINK_INVALID =
  "Dieser Einrichtungslink gilt nicht (mehr). Bitte bei einem Admin einen neuen erfragen.";

/**
 * Wer sich nur per Passkey anmeldet und ihn über einen Einrichtungslink auf
 * das Gerät bekommt: Einsatzleiter mobil und Funktionskonten (Spez. 24).
 */
const SETUP_LINK_ROLES: string[] = ["einsatzleiter_mobil", "funktion"];

/** Wem ein gültiger Einrichtungslink gehört. */
export interface SetupLinkOwner {
  userId: string;
  username: string;
  expiresAt: Date;
}

/**
 * Erzeugt einen Einrichtungslink für ein aktives Funktionskonto oder Konto
 * der Rolle Einsatzleiter mobil: 4 Stunden gültig, einmal nutzbar. Noch offene Links
 * des Kontos verfallen damit, und das Konto verliert seine Passkeys und
 * Sitzungen: Hat jemand anderes einen früheren Link zuerst eingelöst, kommt
 * er danach nicht mehr herein. Liefert den Token, der nur hier im Klartext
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
    if (!SETUP_LINK_ROLES.includes(user.role)) {
      throw new ValidationError(
        "Einrichtungslinks gibt es nur für Funktionskonten und die Rolle Einsatzleiter mobil; alle anderen legen Passkeys auf ihrer Kontoseite an.",
      );
    }
    if (!user.active) {
      throw new ValidationError("Das Konto ist deaktiviert.");
    }
    await revokeLoginsOfUser(tx, userId);
    const removed = await removeAllPasskeys(tx, userId);
    await tx.query(
      `INSERT INTO passkey_setup_links (token_hash, user_id, created_by, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [hashToken(token), userId, actor, expiresAt],
    );
    await appendSystemLogEntry(tx, {
      kind: "nutzer-einrichtungslink-erzeugt",
      actor,
      text: `Einrichtungslink für „${user.username}“ erzeugt, gültig ${TTL_HOURS} Stunden${passkeysRemovedNote(removed)}`,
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
        AND u.deactivated_at IS NULL AND u.role = ANY($2)`,
    [hashToken(token), SETUP_LINK_ROLES],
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
    // Unter der Sperre der Nutzerzeile noch einmal prüfen: Ein gleichzeitiger
    // Rollenwechsel oder das Deaktivieren gewinnt.
    await addPasskey(db, user, name, response, config, async (tx) => {
      const { rows: still } = await tx.query(
        `SELECT 1 FROM users
          WHERE id = $1 AND deactivated_at IS NULL
            AND role = ANY($2)`,
        [user.id, SETUP_LINK_ROLES],
      );
      if (still.length === 0) throw new ValidationError(SETUP_LINK_INVALID);
    });
  } catch (error) {
    await db.query(
      "UPDATE passkey_setup_links SET used_at = NULL WHERE token_hash = $1",
      [hashToken(token)],
    );
    throw error;
  }
  return user;
}

/** Widerruft den offenen Einrichtungslink eines Kontos. */
export async function revokeSetupLink(
  db: Queryable,
  userId: unknown,
  actor: string,
): Promise<void> {
  assertUuid(userId);
  const { rows } = await db.query<{ username: string }>(
    `DELETE FROM passkey_setup_links AS l USING users AS u
      WHERE l.user_id = $1 AND u.id = l.user_id
        AND l.used_at IS NULL AND l.expires_at > now()
      RETURNING u.username`,
    [userId],
  );
  if (!rows[0]) {
    throw new ValidationError("Es gibt keinen offenen Einrichtungslink.");
  }
  await appendSystemLogEntry(db, {
    kind: "nutzer-einrichtungslink-widerrufen",
    actor,
    text: `Einrichtungslink für „${rows[0].username}“ widerrufen`,
  });
}

/** Bis wann ein Konto einen offenen Einrichtungslink hat, je Nutzer-ID. */
export async function openSetupLinks(
  db: Queryable,
): Promise<Map<string, Date>> {
  const { rows } = await db.query<{ user_id: string; expires_at: Date }>(
    `SELECT user_id, expires_at FROM passkey_setup_links
      WHERE used_at IS NULL AND expires_at > now()`,
  );
  return new Map(rows.map((r) => [r.user_id, new Date(r.expires_at)]));
}

/**
 * Einrichtungslinks, die in den letzten 24 Stunden eingelöst wurden: Admins
 * sehen so, wenn jemand einen Link benutzt hat, den sie nicht erwarteten.
 */
export async function recentlyUsedSetupLinks(
  db: Queryable,
): Promise<{ username: string; usedAt: Date }[]> {
  const { rows } = await db.query<{ username: string; used_at: Date }>(
    `SELECT u.username, l.used_at
       FROM passkey_setup_links AS l JOIN users AS u ON u.id = l.user_id
      WHERE l.used_at > now() - interval '24 hours'
      ORDER BY l.used_at DESC`,
  );
  return rows.map((r) => ({
    username: r.username,
    usedAt: new Date(r.used_at),
  }));
}

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
