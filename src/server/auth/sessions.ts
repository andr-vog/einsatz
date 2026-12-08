import { createHash } from "node:crypto";
import type { Queryable } from "@/server/db/db";
import { helferDisplayName } from "@/server/helfer/helfer-names";
import { forgetDevicesOfUser } from "./known-devices";
import { deleteChallengesForUser } from "./login-challenges";
import type { AuthenticatedUser, Role } from "./users";

/** Ohne Nutzung endet eine Sitzung nach 24 Stunden. */
const SESSION_IDLE_MS = 24 * 60 * 60 * 1000;

/**
 * Die letzte Nutzung wird höchstens so oft geschrieben; die Leerlaufprüfung
 * gibt diesen Nachlauf dazu, damit keine Sitzung vor 24 Stunden endet.
 */
const SESSION_USE_WRITE_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Eine neue Session gilt ab `now` als zuletzt genutzt. `secondFactor`: ob die
 * Anmeldung einen zweiten Faktor hatte.
 */
export async function insertSession(
  db: Queryable,
  session: {
    token: string;
    userId: string;
    expiresAt: Date;
    secondFactor?: boolean;
  },
  now: Date = new Date(),
): Promise<void> {
  await db.query(
    `INSERT INTO sessions
       (token_hash, user_id, expires_at, last_seen_at, second_factor)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      hashSessionToken(session.token),
      session.userId,
      session.expiresAt.toISOString(),
      now.toISOString(),
      session.secondFactor ?? false,
    ],
  );
}

/**
 * Ob diese gültige Sitzung mit zweitem Faktor entstand. An
 * Patientenprotokolle kommt nur eine solche (Spezifikation 20,
 * Voraussetzung 10): Die Pflicht greift sonst erst bei der nächsten
 * Anmeldung.
 */
export async function sessionHasSecondFactor(
  db: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { rows } = await db.query<{ second_factor: boolean }>(
    `SELECT second_factor FROM sessions
      WHERE token_hash = $1 AND expires_at > $2 AND last_seen_at > $3`,
    [hashSessionToken(token), now.toISOString(), idleCutoff(now).toISOString()],
  );
  return rows[0]?.second_factor ?? false;
}

/**
 * Wann diese gültige Sitzung ohne weitere Nutzung endet: am Ablauf oder nach
 * der Leerlaufzeit, was früher kommt; null, wenn sie nicht (mehr) gilt.
 */
export async function sessionEnd(
  db: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<Date | null> {
  const { rows } = await db.query<{ ends_at: Date }>(
    `SELECT least(expires_at, last_seen_at + make_interval(secs => $4 / 1000.0)) AS ends_at
       FROM sessions
      WHERE token_hash = $1 AND expires_at > $2 AND last_seen_at > $3`,
    [
      hashSessionToken(token),
      now.toISOString(),
      idleCutoff(now).toISOString(),
      SESSION_IDLE_MS + SESSION_USE_WRITE_INTERVAL_MS,
    ],
  );
  return rows[0] ? new Date(rows[0].ends_at) : null;
}

/**
 * Hält fest, dass der Nutzer die Session gerade genutzt hat, höchstens alle
 * 5 Minuten ein Schreibvorgang.
 */
export async function recordSessionUse(
  db: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<void> {
  await db.query(
    `UPDATE sessions SET last_seen_at = $2
      WHERE token_hash = $1 AND last_seen_at <= $3`,
    [
      hashSessionToken(token),
      now.toISOString(),
      new Date(now.getTime() - SESSION_USE_WRITE_INTERVAL_MS).toISOString(),
    ],
  );
}

/** Beendet eine einzelne Session (Abmelden am aktuellen Gerät). */
export async function deleteSession(
  db: Queryable,
  token: string,
): Promise<void> {
  await db.query("DELETE FROM sessions WHERE token_hash = $1", [
    hashSessionToken(token),
  ]);
}

/**
 * Räumt abgelaufene und zu lange ungenutzte Sessions weg (Purge-on-write,
 * kein Scheduler nötig).
 */
export async function deleteExpiredSessions(
  db: Queryable,
  now: Date = new Date(),
): Promise<void> {
  await db.query(
    "DELETE FROM sessions WHERE expires_at <= $1 OR last_seen_at <= $2",
    [now.toISOString(), idleCutoff(now).toISOString()],
  );
}

/**
 * Widerruft alle Sitzungen eines Nutzers und beendet seine offenen
 * Vor-Anmeldungen (nach Passwortwechsel, Rollenwechsel, Deaktivieren oder
 * 2FA-Reset, Passkey entfernt): Auch eine halbe Anmeldung von vorher führt
 * dann nicht mehr hinein, kein Gerät gilt mehr als bekannt, und ein offener
 * Einrichtungslink verfällt.
 */
export async function revokeLoginsOfUser(
  db: Queryable,
  userId: string,
): Promise<void> {
  await db.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
  await deleteChallengesForUser(db, userId);
  await forgetDevicesOfUser(db, userId);
  await db.query(
    "DELETE FROM passkey_setup_links WHERE user_id = $1 AND used_at IS NULL",
    [userId],
  );
  await db.query(
    "DELETE FROM invitations WHERE user_id = $1 AND used_at IS NULL",
    [userId],
  );
  // Rücksetzlinks verfallen, bleiben aber für das Limit je Stunde gezählt.
  await db.query(
    `UPDATE password_reset_links SET expires_at = least(expires_at, now())
      WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );
}

/** „Überall abmelden": beendet alle Sessions des Nutzers außer dieser. */
export async function deleteOtherSessionsOfUser(
  db: Queryable,
  userId: string,
  keepToken: string,
): Promise<void> {
  await db.query(
    "DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2",
    [userId, hashSessionToken(keepToken)],
  );
}

interface JoinedRow {
  id: string;
  username: string;
  role: Role;
  first_name: string | null;
  last_name: string | null;
  abbreviation: string | null;
}

/**
 * Liefert den (hash-freien) Nutzer zu einem gültigen (nicht abgelaufenen,
 * nicht zu lange ungenutzten) Session-Token. Schreibt nichts: ob die Anfrage
 * eine Nutzung war, entscheidet der Aufrufer. Der Passwort-Hash bleibt bewusst
 * außen vor – die Session-Auflösung braucht ihn nicht und er soll nicht breit
 * weitergereicht werden.
 */
export async function findUserBySessionToken(
  db: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<AuthenticatedUser | null> {
  const { rows } = await db.query<JoinedRow>(
    `SELECT u.id, u.username, u.role, u.first_name, u.last_name,
            o.abbreviation
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE s.token_hash = $1 AND s.expires_at > $2 AND s.last_seen_at > $3
        AND u.deactivated_at IS NULL`,
    [hashSessionToken(token), now.toISOString(), idleCutoff(now).toISOString()],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    displayName:
      row.first_name && row.last_name
        ? helferDisplayName({
            firstName: row.first_name,
            lastName: row.last_name,
            abbreviation: row.abbreviation,
          })
        : row.username,
  };
}

/** Wer zuletzt vor diesem Zeitpunkt genutzt wurde, ist zu lange ungenutzt. */
function idleCutoff(now: Date): Date {
  return new Date(
    now.getTime() - SESSION_IDLE_MS - SESSION_USE_WRITE_INTERVAL_MS,
  );
}

/** Nur der Hash liegt in der DB: wer die Tabelle liest, hat keine Sitzung. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
