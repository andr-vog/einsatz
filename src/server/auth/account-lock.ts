import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { findUserById, findUserByUsername } from "./users";

/** Nach so vielen Fehlversuchen innerhalb von {@link FAILURE_WINDOW_MS} … */
export const LOCK_AFTER_FAILURES = 10;
export const FAILURE_WINDOW_MS = 15 * 60_000;
/** … ist die Passwort-Anmeldung so lange gesperrt. */
export const LOCK_DURATION_MS = 15 * 60_000;

const key = (username: string) => username.toLowerCase();

/** Bis wann die Passwort-Anmeldung dieses Nutzernamens gesperrt ist, sonst `null`. */
export async function lockedUntil(
  db: Queryable,
  username: string,
  now: Date = new Date(),
): Promise<Date | null> {
  const { rows } = await db.query<{ locked_until: Date }>(
    `SELECT locked_until FROM login_locks
      WHERE username_lower = $1 AND locked_until > $2`,
    [key(username), now.toISOString()],
  );
  return rows[0] ? new Date(rows[0].locked_until) : null;
}

/**
 * Zählt einen Fehlversuch. Ist es der zehnte binnen 15 Minuten, beginnt die
 * Sperre; `lockedNow` sagt, ob dieser Versuch sie ausgelöst hat. Die bis
 * dahin gezählten Versuche verfallen mit der Sperre.
 */
export async function recordFailure(
  db: Queryable,
  username: string,
  now: Date = new Date(),
): Promise<{ lockedNow: boolean }> {
  // In einer Transaktion gilt die Reihenfolge je Nutzername wie beim
  // Vormerken (siehe {@link reserveFailure}) bis zu ihrem Ende.
  await lockUsername(db, key(username));
  await countFailure(db, key(username), now);
  const confirmed = await countConfirmedFailures(db, key(username), now);
  return lockIfDue(db, key(username), confirmed, now);
}

/** Ein vorab gezählter Versuch der Passwort-Anmeldung. */
export interface FailureReservation {
  username: string;
  id: string;
  count: number;
}

/**
 * Zählt einen Versuch der Passwort-Anmeldung schon **vor** der Prüfung des
 * Passworts als Fehlversuch, nacheinander je Nutzername. So kommen auch viele
 * gleichzeitige Versuche nicht an der Sperre vorbei: Höchstens zehn werden
 * geprüft. `null` heißt gesperrt oder schon zehn Versuche unterwegs; der
 * Versuch wird dann nicht geprüft und nicht gezählt.
 */
export async function reserveFailure(
  db: Db,
  username: string,
  now: Date = new Date(),
): Promise<FailureReservation | null> {
  const name = key(username);
  return oneAtATime(db, name, async (tx) => {
    if (await lockedUntil(tx, name, now)) return null;
    const counted = await countFailure(tx, name, now, { pending: true });
    if (counted.count > LOCK_AFTER_FAILURES) {
      await releaseFailure(tx, counted);
      return null;
    }
    return { username: name, ...counted };
  });
}

/** Ein richtiges Passwort: Der vorab gezählte Versuch zählt doch nicht. */
export async function releaseFailure(
  db: Queryable,
  reservation: { id: string },
): Promise<void> {
  await db.query("DELETE FROM login_failures WHERE id = $1", [reservation.id]);
}

/**
 * Ein falsches Passwort: Der vorab gezählte Versuch bleibt und gilt als
 * bestätigt; ist es der zehnte bestätigte, beginnt die Sperre. Versuche, die
 * noch in Prüfung sind, zählen dafür nicht: Einer davon kann das richtige
 * Passwort sein.
 */
export async function confirmFailure(
  db: Db,
  reservation: FailureReservation,
  now: Date = new Date(),
): Promise<{ lockedNow: boolean }> {
  // Wie das Vormerken nacheinander je Nutzername: Ein gleichzeitiges
  // Vormerken soll die Sperre entweder vorfinden oder mitgezählt werden,
  // nicht zwischen Sperre und Verfallen der Versuche fallen.
  return oneAtATime(db, reservation.username, async (tx) => {
    await tx.query("UPDATE login_failures SET pending = false WHERE id = $1", [
      reservation.id,
    ]);
    const confirmed = await countConfirmedFailures(
      tx,
      reservation.username,
      now,
    );
    return lockIfDue(tx, reservation.username, confirmed, now);
  });
}

function oneAtATime<T>(
  db: Db,
  name: string,
  fn: (tx: Queryable) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await lockUsername(tx, name);
    return fn(tx);
  });
}

async function lockUsername(db: Queryable, name: string): Promise<void> {
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
    `login:${name}`,
  ]);
}

/**
 * Zählt einen Fehlversuch und liefert seine ID und die Zahl aller Versuche
 * im Fenster, bestätigter und noch geprüfter.
 */
async function countFailure(
  db: Queryable,
  name: string,
  now: Date,
  { pending }: { pending: boolean } = { pending: false },
): Promise<{ id: string; count: number }> {
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO login_failures (username_lower, failed_at, pending)
     VALUES ($1, $2, $3) RETURNING id`,
    [name, now.toISOString(), pending],
  );
  const { rows } = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM login_failures
      WHERE username_lower = $1 AND failed_at > $2`,
    [name, windowStart(now)],
  );
  return { id: String(inserted.rows[0].id), count: rows[0].count };
}

async function countConfirmedFailures(
  db: Queryable,
  name: string,
  now: Date,
): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM login_failures
      WHERE username_lower = $1 AND failed_at > $2 AND NOT pending`,
    [name, windowStart(now)],
  );
  return rows[0].count;
}

const windowStart = (now: Date): string =>
  new Date(now.getTime() - FAILURE_WINDOW_MS).toISOString();

async function lockIfDue(
  db: Queryable,
  name: string,
  count: number,
  now: Date,
): Promise<{ lockedNow: boolean }> {
  if (count < LOCK_AFTER_FAILURES) return { lockedNow: false };
  // Nur wer die Sperre tatsächlich setzt, meldet sie; ein gleichzeitiger
  // zweiter Versuch findet sie schon vor.
  const locked = await db.query(
    `INSERT INTO login_locks (username_lower, locked_until) VALUES ($1, $2)
     ON CONFLICT (username_lower) DO UPDATE SET locked_until = EXCLUDED.locked_until
       WHERE login_locks.locked_until <= $3
     RETURNING username_lower`,
    [
      name,
      new Date(now.getTime() + LOCK_DURATION_MS).toISOString(),
      now.toISOString(),
    ],
  );
  await clearFailures(db, name);
  return { lockedNow: locked.rows.length > 0 };
}

/** Nach erfolgreicher Anmeldung zählt kein früherer Fehlversuch mehr. */
export async function clearFailures(
  db: Queryable,
  username: string,
): Promise<void> {
  await db.query("DELETE FROM login_failures WHERE username_lower = $1", [
    key(username),
  ]);
}

/**
 * Hebt die Sperre eines Kontos vorzeitig auf und hält das im Systemprotokoll
 * fest. Die eigene Sperre kann ein Admin nicht aufheben.
 */
export async function unlockAccount(
  db: Queryable,
  id: string,
  actor: { id: string; username: string },
): Promise<void> {
  assertUuid(id);
  if (id === actor.id) {
    throw new ValidationError("Die eigene Sperre lässt sich nicht aufheben.");
  }
  const user = await findUserById(db, id);
  if (!user) throw new ValidationError("Nutzer nicht gefunden.");
  await liftLock(db, user.username, {
    actor: actor.username,
    text: `Sperre der Passwort-Anmeldung von „${user.username}“ aufgehoben`,
  });
}

/**
 * Für den Notfall auf der Kommandozeile (`npm run user:unlock`), etwa wenn
 * alle Admins gesperrt sind: hebt die Sperre eines Nutzernamens auf, ohne
 * angemeldeten Admin, und hält das im Systemprotokoll fest.
 */
export async function unlockAccountByName(
  db: Queryable,
  username: string,
): Promise<void> {
  const user = await findUserByUsername(db, username);
  if (!user) throw new ValidationError("Nutzer nicht gefunden.");
  await liftLock(db, user.username, {
    actor: null,
    text: `Sperre der Passwort-Anmeldung von „${user.username}“ auf der Kommandozeile aufgehoben`,
  });
}

async function liftLock(
  db: Queryable,
  username: string,
  log: { actor: string | null; text: string },
): Promise<void> {
  const { rows } = await db.query(
    "DELETE FROM login_locks WHERE username_lower = $1 AND locked_until > now() RETURNING 1",
    [key(username)],
  );
  if (rows.length === 0) {
    throw new ValidationError("Das Konto ist nicht gesperrt.");
  }
  await clearFailures(db, username);
  await appendSystemLogEntry(db, { kind: "nutzer-entsperrt", ...log });
}

/**
 * Räumt Fehlversuche weg, die nicht mehr zählen, und abgelaufene Sperren;
 * läuft mit dem täglichen Aufräumen des Systemprotokolls.
 */
export async function pruneExpiredFailures(
  db: Queryable,
  now: Date = new Date(),
): Promise<void> {
  await db.query("DELETE FROM login_failures WHERE failed_at <= $1", [
    new Date(now.getTime() - FAILURE_WINDOW_MS).toISOString(),
  ]);
  await db.query("DELETE FROM login_locks WHERE locked_until <= $1", [
    now.toISOString(),
  ]);
}
