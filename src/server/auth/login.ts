import { randomBytes } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { truncatedIp } from "@/server/http/ip-address";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import {
  clearFailures,
  confirmFailure,
  type FailureReservation,
  LOCK_AFTER_FAILURES,
  LOCK_DURATION_MS,
  lockedUntil,
  recordFailure,
  releaseFailure,
  reserveFailure,
} from "./account-lock";
import {
  type Challenge,
  claimChallengeAttempt,
  deleteChallenge,
  findChallenge,
} from "./login-challenges";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "./password";
import type { LoginRateLimiter } from "./rate-limit";
import { countRecoveryCodes, redeemRecoveryCode } from "./recovery-codes";
import { deleteExpiredSessions, insertSession } from "./sessions";
import { verifyUserTotp } from "./totp";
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
 * Wie {@link authenticate}, sagt aber auch, warum ein richtiges Passwort nicht
 * anmeldet (deaktiviertes Konto, oder Einsatzleiter mobil, die sich nur per
 * Passkey anmeldet): fürs Systemprotokoll, nie für den Nutzer.
 */
async function checkCredentials(
  db: Queryable,
  username: string,
  password: string,
): Promise<{ user: User | null; refused: string | null }> {
  const user = await findUserByUsername(db, username);
  if (!user) {
    // Gegen einen Dummy-Hash vergleichen, um die Antwortzeit anzugleichen.
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return { user: null, refused: null };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    return { user: null, refused: null };
  }
  // Erst nach der Passwortprüfung, damit die Antwortzeit nichts verrät.
  if (!user.active) return { user: null, refused: "Konto deaktiviert" };
  if (user.role === "einsatzleiter_mobil") {
    return { user: null, refused: "nur per Passkey" };
  }
  return { user, refused: null };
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
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  username: string,
  password: string,
): Promise<LoginAttempt> {
  // Gesperrt: ohne Prüfung ablehnen, mit derselben Meldung wie das IP-Limit,
  // damit die Sperre nicht verrät, ob es das Konto gibt. Der Versuch zählt
  // trotzdem gegen das IP-Limit, damit eine einzelne Adresse ein Konto nicht
  // dauerhaft gesperrt halten kann.
  let reservation: FailureReservation | null = null;
  let refused: string | null = null;
  const attempt = await limiter.attempt(ip, username, async () => {
    reservation = await reserveFailure(db, username);
    if (!reservation) return null;
    const checked = await checkCredentials(db, username, password);
    refused = checked.refused;
    return checked.user;
  });
  if (attempt.status === "rate-limited" || !reservation) {
    return { status: "rate-limited" };
  }
  // Ein richtiges Passwort allein ist noch keine Anmeldung: Protokoll und
  // Zurücksetzen der Fehlversuche folgen erst mit completeLogin.
  if (attempt.result) {
    await releaseFailure(db, reservation);
    return { status: "ok", user: attempt.result };
  }
  const known = await findUserByUsername(db, username);
  await logLoginFailure(
    db,
    known?.username ?? null,
    known
      ? `Anmeldung von „${known.username}“ fehlgeschlagen${refused ? ` (${refused})` : ""}`
      : "Anmeldung mit unbekanntem Nutzernamen fehlgeschlagen",
    ip,
    await confirmFailure(db, reservation),
  );
  return { status: "invalid" };
}

/**
 * Hält einen Fehlversuch im Systemprotokoll fest, zählt ihn für die
 * Kontosperre und meldet eine dadurch ausgelöste Sperre eines Kontos.
 */
async function recordLoginFailure(
  db: Queryable,
  typedUsername: string,
  knownUsername: string | null,
  text: string,
  ip: string,
): Promise<{ lockedNow: boolean }> {
  const counted = await recordFailure(db, typedUsername);
  await logLoginFailure(db, knownUsername, text, ip, counted);
  return counted;
}

/** Fehlversuch und eine dadurch ausgelöste Sperre ins Systemprotokoll. */
async function logLoginFailure(
  db: Queryable,
  knownUsername: string | null,
  text: string,
  ip: string,
  { lockedNow }: { lockedNow: boolean },
): Promise<void> {
  await appendSystemLogEntry(db, {
    kind: "anmeldung-fehlgeschlagen",
    actor: knownUsername,
    text,
    ip: truncatedIp(ip),
  });
  if (lockedNow && knownUsername) {
    await appendSystemLogEntry(db, {
      kind: "anmeldung-gesperrt",
      actor: knownUsername,
      text: `Passwort-Anmeldung von „${knownUsername}“ nach ${LOCK_AFTER_FAILURES} Fehlversuchen für ${LOCK_DURATION_MS / 60_000} Minuten gesperrt`,
      ip: truncatedIp(ip),
    });
  }
}

/** Womit sich jemand angemeldet hat, wie es im Systemprotokoll steht. */
export type LoginMethod =
  | "Passwort"
  | "Passwort und TOTP"
  | "Wiederherstellungscode"
  | "Passkey"
  | "Passkey über Einrichtungslink";

/**
 * Schließt eine Anmeldung ab: Die Fehlversuche verfallen, das
 * Systemprotokoll hält Anmeldung und Verfahren fest, und eine Sitzung
 * entsteht. Eine Anmeldung per Passkey lässt Fehlversuche und Kontosperre
 * stehen: Sie gelten der Passwort-Anmeldung, die womöglich jemand anderes
 * gerade errät.
 */
export async function completeLogin(
  db: Db,
  user: { id: string; username: string },
  ip: string,
  method: LoginMethod,
): Promise<{ token: string; expiresAt: Date }> {
  if (!method.startsWith("Passkey")) await clearFailures(db, user.username);
  await appendSystemLogEntry(db, {
    kind: "anmeldung-erfolgreich",
    actor: user.username,
    text: `Anmeldung von „${user.username}“ mit ${method}`,
    ip: truncatedIp(ip),
  });
  return createSession(db, user.id);
}

export type SecondFactorResult =
  | { status: "ok"; user: Challenge; method: LoginMethod }
  | { status: "invalid" }
  | { status: "expired" }
  | { status: "locked" }
  | { status: "rate-limited" };

/**
 * Prüft den zweiten Faktor einer Vor-Anmeldung: einen TOTP-Code oder einen
 * Wiederherstellungscode. Jeder Versuch zählt gegen das IP-Limit des Kontos;
 * ein Fehlversuch steht im Systemprotokoll und zählt für die Kontosperre;
 * nach fünf endet die Vor-Anmeldung. Ist das Konto gesperrt, gilt auch der
 * richtige Code nicht.
 */
export async function verifySecondFactor(
  db: Db,
  limiter: LoginRateLimiter,
  challengeToken: string,
  code: string,
  ip: string,
): Promise<SecondFactorResult> {
  const challenge = await findChallenge(db, challengeToken, "zweiter-faktor");
  if (!challenge) return { status: "expired" };
  let result: SecondFactorResult = { status: "expired" };
  const attempt = await limiter.attempt(ip, challenge.username, async () => {
    result = await db.transaction((tx) =>
      checkSecondFactor(tx, challengeToken, code, ip),
    );
    return result.status === "ok";
  });
  return attempt.status === "rate-limited" ? attempt : result;
}

/**
 * Ein Versuch, in einer Transaktion: Die Nutzerzeile ist gesperrt, solange er
 * läuft, sodass gleichzeitige Versuche desselben Kontos nacheinander laufen.
 * Der Versuch ist verbucht, bevor der Code geprüft wird.
 */
async function checkSecondFactor(
  tx: Queryable,
  challengeToken: string,
  code: string,
  ip: string,
): Promise<SecondFactorResult> {
  const claimed = await claimChallengeAttempt(
    tx,
    challengeToken,
    "zweiter-faktor",
  );
  if (!claimed) return { status: "expired" };
  const { lastAttempt, ...challenge } = claimed;
  if (await lockedUntil(tx, challenge.username)) {
    await deleteChallenge(tx, challengeToken);
    return { status: "locked" };
  }
  const typed = typeof code === "string" ? code.trim() : "";
  if (/^\d{6}$/.test(typed)) {
    if (await verifyUserTotp(tx, challenge.userId, typed)) {
      await deleteChallenge(tx, challengeToken);
      return { status: "ok", user: challenge, method: "Passwort und TOTP" };
    }
  } else if (await redeemRecoveryCode(tx, challenge.userId, typed)) {
    await deleteChallenge(tx, challengeToken);
    const left = await countRecoveryCodes(tx, challenge.userId);
    await appendSystemLogEntry(tx, {
      kind: "wiederherstellungscode-genutzt",
      actor: challenge.username,
      text: `Wiederherstellungscode von „${challenge.username}“ genutzt, noch ${left} übrig`,
    });
    return { status: "ok", user: challenge, method: "Wiederherstellungscode" };
  }
  const { lockedNow } = await recordLoginFailure(
    tx,
    challenge.username,
    challenge.username,
    `Anmeldung von „${challenge.username}“ fehlgeschlagen (zweiter Faktor)`,
    ip,
  );
  if (lockedNow) {
    await deleteChallenge(tx, challengeToken);
    return { status: "locked" };
  }
  if (lastAttempt) {
    await deleteChallenge(tx, challengeToken);
    return { status: "expired" };
  }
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
