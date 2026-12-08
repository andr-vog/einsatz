import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";

export type Role = "admin" | "fuehrung" | "helfer" | "funktion";

/**
 * Rollen vor dem Rollenmodell der Spezifikation 24. Es gibt sie nur noch an
 * deaktivierten Konten (Migration 092): Sie lassen sich in Helfer umwandeln
 * oder löschen, aber nicht wieder aktivieren.
 */
export type LegacyRole = "mitarbeit" | "einsatzleiter_mobil";

/** Was in `users.role` stehen kann. */
export type AccountRole = Role | LegacyRole;

export const isLegacyRole = (role: AccountRole): role is LegacyRole =>
  role === "mitarbeit" || role === "einsatzleiter_mobil";

/** Ein Konto mit einer Rolle von heute, wie es sich anmelden kann. */
export type CurrentUser = User & { role: Role };

export const hasCurrentRole = (user: User): user is CurrentUser =>
  !isLegacyRole(user.role);

/**
 * Der breit durch die App gereichte Identitätstyp – **ohne** Passwort-Hash.
 * Was `getCurrentUser`/`requireUser`/`requireAdmin`/`listUsers` liefern.
 */
export interface AuthenticatedUser {
  id: string;
  username: string;
  role: Role;
  /**
   * Wie die Person in ETB und Protokollen heißt (Spezifikation 24): „Stefan
   * Koch (GRO)“; ohne hinterlegten Namen der Nutzername. Nur die angemeldete
   * Sitzung kennt ihn ({@link actorName}).
   */
  displayName?: string;
}

/** Der Urheber, unter dem eine Änderung festgehalten wird: der angezeigte Name. */
export const actorName = (
  user: Pick<AuthenticatedUser, "username" | "displayName">,
): string => user.displayName ?? user.username;

/**
 * Nur auth-intern: der Identitätstyp **mit** Passwort-Hash. Ausschließlich für
 * die Passwortprüfung ({@link findUserByUsername}/{@link findUserById}); nie an
 * Aufrufer außerhalb der Auth-Schicht weiterreichen.
 */
export interface User extends Omit<AuthenticatedUser, "role"> {
  /** Eine alte Rolle nur an einem deaktivierten Konto. */
  role: AccountRole;
  passwordHash: string;
  /** Ein deaktivierter Nutzer kann sich nicht anmelden. */
  active: boolean;
  /** Ob das Passwort von einem Admin stammt und bei der nächsten Anmeldung
   *  durch ein eigenes ersetzt werden muss. */
  passwordChangeRequired: boolean;
  /** Ob das Konto einen Zugang hat; vorab angelegte Helfer haben keinen. */
  hasAccess: boolean;
}

/** Ein Konto, wie die Nutzerverwaltung es zeigt. */
export interface Account extends Omit<AuthenticatedUser, "role"> {
  /** Eine alte Rolle nur an einem deaktivierten Konto. */
  role: AccountRole;
  /** Funktionskonto: seine Art („anzeige“, „uhs“), sonst null. */
  deviceKind: string | null;
  active: boolean;
  /** Bis wann die Passwort-Anmeldung gesperrt ist (Kontosperre), sonst `null`. */
  lockedUntil: Date | null;
  /** Ob die Zwei-Faktor-Anmeldung (TOTP) eingerichtet ist. */
  twoFactor: boolean;
  /** Die E-Mail-Adresse für Rücksetzlinks und Hinweise, sonst null. */
  email: string | null;
}

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  role: AccountRole;
  deactivated_at: Date | string | null;
  password_change_required: boolean;
  has_access: boolean;
}

const USER_COLUMNS =
  "id, username, password_hash, role, deactivated_at, password_change_required, access_since IS NOT NULL AS has_access";

const toUser = (row: UserRow): User => ({
  id: row.id,
  username: row.username,
  passwordHash: row.password_hash,
  role: row.role,
  active: row.deactivated_at === null,
  passwordChangeRequired: row.password_change_required,
  hasAccess: row.has_access,
});

export async function insertUser(
  db: Queryable,
  user: {
    username: string;
    passwordHash: string;
    role: Role;
    passwordChangeRequired?: boolean;
    /** Nur für Funktionskonten: was das Gerät tut (Spezifikation 24). */
    deviceKind?: string;
  },
): Promise<User> {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (id, username, password_hash, role, password_change_required, device_kind)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${USER_COLUMNS}`,
    [
      randomUUID(),
      user.username,
      user.passwordHash,
      user.role,
      user.passwordChangeRequired ?? false,
      user.role === "funktion" ? (user.deviceKind ?? "anzeige") : null,
    ],
  );
  return toUser(rows[0]);
}

/** Ohne Rücksicht auf Groß- und Kleinschreibung, wie die Eindeutigkeit der Namen. */
export async function findUserByUsername(
  db: Queryable,
  username: string,
): Promise<User | null> {
  const { rows } = await db.query<UserRow>(
    `SELECT ${USER_COLUMNS} FROM users WHERE lower(username) = lower($1)`,
    [username],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

export async function findUserById(
  db: Queryable,
  id: string,
): Promise<User | null> {
  const { rows } = await db.query<UserRow>(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
    [id],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

/** Alle Konten, auch deaktivierte, alphabetisch nach Nutzername – ohne Passwort-Hash. */
export async function listUsers(db: Queryable): Promise<Account[]> {
  const { rows } = await db.query<
    UserRow & {
      locked_until: Date | null;
      two_factor: boolean;
      device_kind: string | null;
      email: string | null;
    }
  >(
    `SELECT u.id, u.username, u.password_hash, u.role, u.deactivated_at,
            l.locked_until, u.totp_secret IS NOT NULL AS two_factor,
            u.device_kind, u.email
       FROM users u
       LEFT JOIN login_locks l
         ON l.username_lower = lower(u.username) AND l.locked_until > now()
      ORDER BY u.username ASC`,
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    role: row.role,
    active: row.deactivated_at === null,
    lockedUntil: row.locked_until ? new Date(row.locked_until) : null,
    twoFactor: row.two_factor,
    deviceKind: row.device_kind,
    email: row.email,
  }));
}

/** Setzt oder löscht die Deaktivierung; liefert, ob sich etwas geändert hat. */
export async function setUserActive(
  db: Queryable,
  id: string,
  active: boolean,
): Promise<boolean> {
  const { rows } = await db.query(
    active
      ? "UPDATE users SET deactivated_at = NULL WHERE id = $1 AND deactivated_at IS NOT NULL RETURNING id"
      : "UPDATE users SET deactivated_at = now() WHERE id = $1 AND deactivated_at IS NULL RETURNING id",
    [id],
  );
  return rows.length > 0;
}

/** Liefert, ob es den Nutzer gab. */
export async function updateUserRole(
  db: Queryable,
  id: string,
  role: Role,
): Promise<boolean> {
  const { rows } = await db.query(
    "UPDATE users SET role = $2 WHERE id = $1 RETURNING id",
    [id, role],
  );
  return rows.length > 0;
}

export async function updateUserPasswordHash(
  db: Queryable,
  id: string,
  passwordHash: string,
  changeRequired: boolean,
): Promise<void> {
  await db.query(
    "UPDATE users SET password_hash = $2, password_change_required = $3 WHERE id = $1",
    [id, passwordHash, changeRequired],
  );
}

/**
 * Lässt das Passwort als eigenes gelten, ohne es zu ändern. Nur für die
 * Testkonten der Entwicklung (`npm run dev:seed`), deren Passwort feststeht.
 */
export async function keepPasswordAsOwn(
  db: Queryable,
  id: string,
): Promise<void> {
  await db.query(
    "UPDATE users SET password_change_required = false WHERE id = $1",
    [id],
  );
}

export async function countUsers(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM users",
  );
  return Number(rows[0].count);
}

/** Die aktiven Admins; deaktivierte können nichts mehr verwalten. */
export async function countAdmins(db: Queryable): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM users WHERE role = 'admin' AND deactivated_at IS NULL",
  );
  return Number(rows[0].count);
}
