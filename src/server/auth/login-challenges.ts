import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "@/server/db/db";
import type { Role } from "./users";

/** Wofür die Vor-Anmeldung steht: zweiten Faktor eingeben, TOTP einrichten
 *  oder das Start-Passwort durch ein eigenes ersetzen. */
export type ChallengePurpose =
  | "zweiter-faktor"
  | "einrichtung"
  | "passwort-aendern";

/**
 * So lange gilt eine Vor-Anmeldung: für die Code-Eingabe 5 Minuten, für die
 * Pflicht-Einrichtung 15, damit Zeit bleibt, eine Authenticator-App zu
 * installieren.
 */
export const CHALLENGE_TTL_MS: Record<ChallengePurpose, number> = {
  "zweiter-faktor": 5 * 60_000,
  einrichtung: 15 * 60_000,
  "passwort-aendern": 15 * 60_000,
};
export const CHALLENGE_MAX_ATTEMPTS = 5;

export interface Challenge {
  userId: string;
  username: string;
  role: Role;
}

/** Nur der Hash des Tokens liegt in der DB, wie bei Sitzungen. */
export const hashChallengeToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Legt nach richtigem Passwort eine Vor-Anmeldung an; liefert ihr Token. */
export async function createChallenge(
  db: Queryable,
  userId: string,
  purpose: ChallengePurpose,
  now: Date = new Date(),
): Promise<string> {
  await db.query("DELETE FROM login_challenges WHERE expires_at <= $1", [
    now.toISOString(),
  ]);
  const token = randomBytes(32).toString("base64url");
  await db.query(
    `INSERT INTO login_challenges (token_hash, user_id, purpose, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [
      hashChallengeToken(token),
      userId,
      purpose,
      new Date(now.getTime() + CHALLENGE_TTL_MS[purpose]).toISOString(),
    ],
  );
  return token;
}

/** Die gültige Vor-Anmeldung zu Token und Zweck eines aktiven Nutzers, sonst `null`. */
export async function findChallenge(
  db: Queryable,
  token: string,
  purpose: ChallengePurpose,
  now: Date = new Date(),
): Promise<Challenge | null> {
  const { rows } = await db.query<{
    user_id: string;
    username: string;
    role: Role;
  }>(
    `SELECT c.user_id, u.username, u.role
       FROM login_challenges c JOIN users u ON u.id = c.user_id
      WHERE c.token_hash = $1 AND c.purpose = $2 AND c.expires_at > $3
        AND c.attempts < $4 AND u.deactivated_at IS NULL`,
    [
      hashChallengeToken(token),
      purpose,
      now.toISOString(),
      CHALLENGE_MAX_ATTEMPTS,
    ],
  );
  const row = rows[0];
  return row
    ? { userId: row.user_id, username: row.username, role: row.role }
    : null;
}

/**
 * Verbucht einen Versuch an einer gültigen Vor-Anmeldung, bevor er geprüft
 * wird, und sperrt dafür die Nutzerzeile bis zum Ende der Transaktion:
 * Gleichzeitige Versuche desselben Kontos laufen so nacheinander, und keiner
 * kommt an der Grenze von fünf Versuchen oder an der Kontosperre vorbei.
 * `lastAttempt` sagt, ob es der fünfte war. Nur innerhalb einer Transaktion
 * aufrufen.
 */
export async function claimChallengeAttempt(
  tx: Queryable,
  token: string,
  purpose: ChallengePurpose,
  now: Date = new Date(),
): Promise<(Challenge & { lastAttempt: boolean }) | null> {
  const { rows: owner } = await tx.query<{ user_id: string }>(
    "SELECT user_id FROM login_challenges WHERE token_hash = $1",
    [hashChallengeToken(token)],
  );
  if (!owner[0]) return null;
  const { rows: users } = await tx.query<{ username: string; role: Role }>(
    `SELECT username, role FROM users
      WHERE id = $1 AND deactivated_at IS NULL FOR UPDATE`,
    [owner[0].user_id],
  );
  if (!users[0]) return null;
  const { rows } = await tx.query<{ attempts: number }>(
    `UPDATE login_challenges SET attempts = attempts + 1
      WHERE token_hash = $1 AND purpose = $2 AND expires_at > $3
        AND attempts < $4
      RETURNING attempts`,
    [
      hashChallengeToken(token),
      purpose,
      now.toISOString(),
      CHALLENGE_MAX_ATTEMPTS,
    ],
  );
  if (!rows[0]) return null;
  return {
    userId: owner[0].user_id,
    username: users[0].username,
    role: users[0].role,
    lastAttempt: rows[0].attempts >= CHALLENGE_MAX_ATTEMPTS,
  };
}

/**
 * Die Vor-Anmeldung zur Einrichtung, wenn genau sie TOTP eingerichtet hat
 * und noch gilt; sonst `null`. Nur sie darf die Anmeldung abschließen.
 */
export async function findConfirmedEnrollment(
  db: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<Challenge | null> {
  const { rows } = await db.query<{
    user_id: string;
    username: string;
    role: Role;
  }>(
    `SELECT c.user_id, u.username, u.role
       FROM login_challenges c JOIN users u ON u.id = c.user_id
      WHERE c.token_hash = $1 AND c.purpose = 'einrichtung'
        AND c.totp_confirmed AND c.expires_at > $2
        AND u.deactivated_at IS NULL`,
    [hashChallengeToken(token), now.toISOString()],
  );
  const row = rows[0];
  return row
    ? { userId: row.user_id, username: row.username, role: row.role }
    : null;
}

export async function deleteChallenge(
  db: Queryable,
  token: string,
): Promise<void> {
  await db.query("DELETE FROM login_challenges WHERE token_hash = $1", [
    hashChallengeToken(token),
  ]);
}

/**
 * Beendet alle offenen Vor-Anmeldungen eines Nutzers, etwa wenn sein
 * Passwort, seine Rolle oder sein zweiter Faktor sich ändert.
 */
export async function deleteChallengesForUser(
  db: Queryable,
  userId: string,
): Promise<void> {
  await db.query("DELETE FROM login_challenges WHERE user_id = $1", [userId]);
}
