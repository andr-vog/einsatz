import { randomBytes } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { truncatedIp } from "@/server/http/ip-address";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "./password";
import type { LoginRateLimiter } from "./rate-limit";
import { deleteExpiredSessions, insertSession } from "./sessions";
import type { User } from "./users";
import { findUserByUsername } from "./users";

/** Langlebige Anmeldung: „angemeldet bleiben" ~30 Tage. */
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Prüft Anmeldedaten. Liefert den Nutzer oder null (Aufrufer meldet generisch). */
export async function authenticate(
  db: Queryable,
  username: string,
  password: string,
): Promise<User | null> {
  return (await checkCredentials(db, username, password)).user;
}

/**
 * Wie {@link authenticate}, sagt aber auch, ob das Passwort zu einem
 * deaktivierten Konto passte: fürs Systemprotokoll, nie für den Nutzer.
 */
async function checkCredentials(
  db: Queryable,
  username: string,
  password: string,
): Promise<{ user: User | null; deactivated: boolean }> {
  const user = await findUserByUsername(db, username);
  if (!user) {
    // Gegen einen Dummy-Hash vergleichen, um die Antwortzeit anzugleichen.
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return { user: null, deactivated: false };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    return { user: null, deactivated: false };
  }
  // Erst nach der Passwortprüfung, damit die Antwortzeit nichts verrät.
  if (!user.active) return { user: null, deactivated: true };
  return { user, deactivated: false };
}

export type LoginAttempt =
  | { status: "ok"; user: User }
  | { status: "rate-limited" }
  | { status: "invalid" };

/**
 * Ein Anmeldeversuch, gezählt gegen das Login-Limit. Jeder geprüfte Versuch
 * steht im Systemprotokoll, mit gekürzter IP-Adresse; ein Nutzername nur, wenn
 * es das Konto gibt.
 */
export async function attemptLogin(
  db: Queryable,
  limiter: LoginRateLimiter,
  ip: string,
  username: string,
  password: string,
): Promise<LoginAttempt> {
  let deactivated = false;
  const attempt = await limiter.attempt(ip, username, async () => {
    const checked = await checkCredentials(db, username, password);
    deactivated = checked.deactivated;
    return checked.user;
  });
  if (attempt.status === "rate-limited") return attempt;
  const user = attempt.result;
  if (user) {
    await appendSystemLogEntry(db, {
      kind: "anmeldung-erfolgreich",
      actor: user.username,
      text: `Anmeldung von „${user.username}“ mit Passwort`,
      ip: truncatedIp(ip),
    });
    return { status: "ok", user };
  }
  const known = await findUserByUsername(db, username);
  await appendSystemLogEntry(db, {
    kind: "anmeldung-fehlgeschlagen",
    actor: known?.username ?? null,
    text: known
      ? `Anmeldung von „${known.username}“ fehlgeschlagen${deactivated ? " (Konto deaktiviert)" : ""}`
      : "Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen",
    ip: truncatedIp(ip),
  });
  return { status: "invalid" };
}

/** Erzeugt eine Session und liefert deren Token samt Ablaufzeitpunkt. */
export async function createSession(
  db: Db,
  userId: string,
  now: number = Date.now(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now + SESSION_TTL_MS);
  await insertSession(db, { token, userId, expiresAt }, new Date(now));
  // Best-effort-Aufräumen abgelaufener Sessions (Purge-on-write). Ein Fehler
  // hier darf die Anmeldung nie blockieren.
  try {
    await deleteExpiredSessions(db, new Date(now));
  } catch (err) {
    console.error("Aufräumen abgelaufener Sessions fehlgeschlagen:", err);
  }
  return { token, expiresAt };
}
