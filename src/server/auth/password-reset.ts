import { createHash, randomBytes } from "node:crypto";
import { type SendMail, sendOverSmtp } from "@/server/archive/archive-mail";
import type { Db, Queryable } from "@/server/db/db";
import { truncatedIp } from "@/server/http/ip-address";
import { type SmtpConfig, smtpConfig } from "@/server/mail/smtp-config";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import {
  clearFailures,
  confirmFailure,
  type FailureReservation,
  LOCK_AFTER_FAILURES,
  LOCK_DURATION_MS,
  releaseFailure,
  reserveFailure,
} from "./account-lock";
import { attemptPasskeyLogin } from "./passkeys";
import { assertPasswordPolicy, hashPassword } from "./password";
import { type LoginRateLimiter, RATE_LIMITED_MESSAGE } from "./rate-limit";
import { countRecoveryCodes, redeemRecoveryCode } from "./recovery-codes";
import { revokeLoginsOfUser } from "./sessions";
import { verifyUserTotp } from "./totp";
import { type WebAuthnConfig, webauthnConfig } from "./webauthn-config";

/**
 * Passwort selbst zurücksetzen (Spezifikation 26): Wer sein Passwort vergessen
 * hat, bekommt einen **Rücksetzlink** an die hinterlegte E-Mail-Adresse und
 * setzt damit ein neues. Hat das Konto einen zweiten Faktor, verlangt der Link
 * ihn; ein fremdes Postfach allein reicht also nicht.
 */

/** So lange gilt ein Rücksetzlink. */
export const PASSWORD_RESET_TTL_MS = 60 * 60_000;

/** Höchstens so viele Rücksetzlinks je Konto und Stunde. */
export const MAX_RESET_MAILS_PER_HOUR = 3;

/** Länger ist keine Eingabe aus dem Formular „Passwort vergessen“. */
export const MAX_RESET_INPUT_LENGTH = 254;

export const RESET_UNAVAILABLE =
  "Passwort zurücksetzen per E-Mail ist hier nicht eingerichtet. Bitte wende dich an die Führung.";
export const RESET_INPUT_MISSING =
  "Bitte Nutzername oder E-Mail-Adresse eingeben.";

/** Wohin es nach dem Zurücksetzen geht: zur Anmeldung, mit Hinweis. */
export const AFTER_RESET = "/login?passwort-geaendert";

export const RESET_LINK_INVALID =
  "Dieser Link gilt nicht (mehr). Bitte über „Passwort vergessen?“ einen neuen anfordern.";
export const SECOND_FACTOR_NEEDED =
  "Bitte zuerst mit dem zweiten Faktor bestätigen.";
export const WRONG_RESET_CODE =
  "Der Code stimmt nicht. Bitte den aktuellen Code der Authenticator-App oder einen Wiederherstellungscode eingeben.";
export const WRONG_RESET_PASSKEY =
  "Dieser Passkey gehört nicht zu diesem Konto.";

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** Rollen, die ihr Passwort selbst zurücksetzen. */
const RESETTABLE_ROLES = ["admin", "fuehrung", "helfer"];

/**
 * Die feste Adresse der Anwendung für Links in E-Mails: die erste aus
 * `WEBAUTHN_ORIGINS` (bzw. `https://<WEBAUTHN_RP_ID>`), nie eine aus der
 * Anfrage. Ohne sie gibt es keine Rücksetzlinks.
 */
export function appOrigin(): string | null {
  try {
    return webauthnConfig()?.origins[0] ?? null;
  } catch {
    return null;
  }
}

/** Der SMTP-Zugang, oder null, wenn der Versand aus oder falsch eingerichtet ist. */
export function usableSmtp(): SmtpConfig | null {
  try {
    return smtpConfig();
  } catch {
    return null;
  }
}

/** Ob die Anmeldeseite „Passwort vergessen?“ anbietet. */
export const passwordResetAvailable = (): boolean =>
  usableSmtp() !== null && appOrigin() !== null;

interface Recipient {
  id: string;
  username: string;
  first_name: string | null;
  email: string;
}

/**
 * Bearbeitet eine Anfrage „Passwort vergessen“: Jedes aktive Konto mit
 * Zugang und E-Mail-Adresse, dessen Nutzername oder Adresse passt, bekommt
 * einen Rücksetzlink, höchstens {@link MAX_RESET_MAILS_PER_HOUR} je Stunde.
 * Sagt nichts darüber, ob es ein Konto gibt, und wirft nicht: Sie läuft nach
 * der Antwort an den Browser. Ohne Versand oder feste Adresse tut sie nichts.
 */
export async function requestPasswordReset(
  db: Db,
  input: unknown,
  ip: string,
  send: SendMail = sendOverSmtp,
): Promise<void> {
  if (typeof input !== "string") return;
  const typed = input.trim();
  if (!typed || typed.length > MAX_RESET_INPUT_LENGTH) return;
  const config = usableSmtp();
  const origin = appOrigin();
  if (!config || !origin) return;
  const { rows } = await db.query<Recipient>(
    `SELECT id, username, first_name, email FROM users
      WHERE (lower(username) = lower($1) OR lower(email) = lower($1))
        AND email IS NOT NULL AND deactivated_at IS NULL
        AND access_since IS NOT NULL AND role = ANY($2::text[])
      ORDER BY username`,
    [typed, RESETTABLE_ROLES],
  );
  for (const recipient of rows) {
    try {
      await mailResetLink(db, recipient, config, origin, ip, send);
    } catch (error) {
      console.error("Rücksetzlink nicht verschickt:", error);
    }
  }
}

async function mailResetLink(
  db: Db,
  recipient: Recipient,
  config: SmtpConfig,
  origin: string,
  ip: string,
  send: SendMail,
): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const issued = await db.transaction(async (tx) => {
    // Die Kontozeile sperren, damit gleichzeitige Anfragen richtig zählen.
    await tx.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [
      recipient.id,
    ]);
    const { rows } = await tx.query<{ count: string }>(
      `SELECT count(*) AS count FROM password_reset_links
        WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
      [recipient.id],
    );
    if (Number(rows[0].count) >= MAX_RESET_MAILS_PER_HOUR) {
      await appendSystemLogEntry(tx, {
        kind: "passwort-link-verschickt",
        actor: null,
        text: `Rücksetzlink für „${recipient.username}“ nicht verschickt: zu viele Anfragen`,
        ip: truncatedIp(ip),
      });
      return false;
    }
    await expireOpenResetLinks(tx, recipient.id);
    await tx.query(
      `INSERT INTO password_reset_links (token_hash, user_id, expires_at, mailed_to)
       VALUES ($1, $2, now() + make_interval(secs => $3), $4)`,
      [
        hashToken(token),
        recipient.id,
        PASSWORD_RESET_TTL_MS / 1000,
        recipient.email,
      ],
    );
    return true;
  });
  if (!issued) return;
  try {
    await send(config, {
      from: config.from,
      to: [recipient.email],
      subject: "Passwort zurücksetzen – Einsatz-Anwendung",
      text: resetMailText({
        firstName: recipient.first_name,
        username: recipient.username,
        url: `${origin}/passwort-neu/${token}`,
      }),
      attachments: [],
    });
  } catch (error) {
    await db.query(
      "DELETE FROM password_reset_links WHERE token_hash = $1 AND used_at IS NULL",
      [hashToken(token)],
    );
    await appendSystemLogEntry(db, {
      kind: "passwort-link-verschickt",
      actor: null,
      text: `Rücksetzlink für „${recipient.username}“ nicht verschickt: Versand fehlgeschlagen`,
      ip: truncatedIp(ip),
    });
    throw error;
  }
  await appendSystemLogEntry(db, {
    kind: "passwort-link-verschickt",
    actor: null,
    text: `Rücksetzlink für „${recipient.username}“ verschickt`,
    ip: truncatedIp(ip),
  });
}

/** Beendet die offenen Rücksetzlinks eines Kontos; gezählt bleiben sie. */
async function expireOpenResetLinks(
  db: Queryable,
  userId: string,
): Promise<void> {
  await db.query(
    `UPDATE password_reset_links SET expires_at = least(expires_at, now())
      WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );
}

/** Wem ein gültiger Rücksetzlink gehört, und was er zum Einlösen braucht. */
export interface ResetLinkOwner {
  userId: string;
  username: string;
  firstName: string | null;
  /** Ob das Konto TOTP hat: Code oder Wiederherstellungscode. */
  totp: boolean;
  /** Ob das Konto Passkeys hat. */
  passkey: boolean;
}

/** Wem der Rücksetzlink gehört, solange er gilt; sonst null. */
export async function findResetLink(
  db: Queryable,
  token: unknown,
): Promise<ResetLinkOwner | null> {
  if (typeof token !== "string" || token.length > 100) return null;
  const { rows } = await db.query<{
    user_id: string;
    username: string;
    first_name: string | null;
    totp: boolean;
    passkey: boolean;
  }>(
    `SELECT l.user_id, u.username, u.first_name,
            u.totp_secret IS NOT NULL AS totp,
            EXISTS (SELECT 1 FROM passkeys p WHERE p.user_id = u.id) AS passkey
       FROM password_reset_links l JOIN users u ON u.id = l.user_id
      WHERE l.token_hash = $1 AND l.used_at IS NULL AND l.expires_at > now()
        AND u.deactivated_at IS NULL AND u.access_since IS NOT NULL
        AND u.role = ANY($2::text[])`,
    [hashToken(token), RESETTABLE_ROLES],
  );
  const row = rows[0];
  return row
    ? {
        userId: row.user_id,
        username: row.username,
        firstName: row.first_name,
        totp: row.totp,
        passkey: row.passkey,
      }
    : null;
}

/** Womit jemand beim Einlösen seinen zweiten Faktor zeigt. */
export type ResetProof =
  | { kind: "none" }
  | { kind: "code"; code: unknown }
  | { kind: "passkey"; response: unknown };

/**
 * Löst einen Rücksetzlink ein: Das neue Passwort gilt, kein Wechsel bei der
 * nächsten Anmeldung. Hat das Konto einen zweiten Faktor, muss `proof` ihn
 * zeigen; ein falscher Code zählt wie bei der Anmeldung gegen Login-Limit
 * und Kontosperre. Danach enden alle Sitzungen, bekannte Geräte und offenen
 * Links, und eine Kontosperre ist aufgehoben. Passkeys und TOTP bleiben.
 * Wirft mit einer Meldung für den Nutzer; liefert das Konto.
 */
export async function redeemResetLink(
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  token: unknown,
  password: unknown,
  proof: ResetProof,
  config: WebAuthnConfig | null = webauthnConfig(),
): Promise<{ id: string; username: string }> {
  const owner = await findResetLink(db, token);
  if (!owner || typeof token !== "string") {
    throw new ValidationError(RESET_LINK_INVALID);
  }
  if (typeof password !== "string") {
    throw new ValidationError("Bitte ein Passwort eingeben.");
  }
  // Vor dem zweiten Faktor, damit ein Wiederherstellungscode nicht für ein
  // abgelehntes Passwort verbraucht wird.
  assertPasswordPolicy(password, owner.username);
  if (owner.totp || owner.passkey) {
    await proveSecondFactor(db, limiter, ip, owner, proof, config);
  }
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `UPDATE password_reset_links SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [hashToken(token)],
    );
    if (rows.length === 0) throw new ValidationError(RESET_LINK_INVALID);
    const { rows: updated } = await tx.query(
      `UPDATE users SET password_hash = $2, password_change_required = false
        WHERE id = $1 AND deactivated_at IS NULL
        RETURNING id`,
      [owner.userId, passwordHash],
    );
    if (updated.length === 0) throw new ValidationError(RESET_LINK_INVALID);
    await revokeLoginsOfUser(tx, owner.userId);
    const unlocked = await tx.query(
      `DELETE FROM login_locks
        WHERE username_lower = lower($1) AND locked_until > now()
        RETURNING 1`,
      [owner.username],
    );
    await clearFailures(tx, owner.username);
    await appendSystemLogEntry(tx, {
      kind: "nutzer-passwort-zurückgesetzt",
      actor: owner.username,
      text: `Passwort von „${owner.username}“ per E-Mail-Link zurückgesetzt${unlocked.rows.length > 0 ? ", Sperre aufgehoben" : ""}`,
      ip: truncatedIp(ip),
    });
  });
  return { id: owner.userId, username: owner.username };
}

async function proveSecondFactor(
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  owner: ResetLinkOwner,
  proof: ResetProof,
  config: WebAuthnConfig | null,
): Promise<void> {
  if (proof.kind === "passkey" && owner.passkey && config) {
    const result = await attemptPasskeyLogin(
      db,
      limiter,
      ip,
      proof.response,
      config,
    );
    if (result.status === "rate-limited") {
      throw new ValidationError(RATE_LIMITED_MESSAGE);
    }
    if (result.status !== "ok" || result.user.id !== owner.userId) {
      throw new ValidationError(WRONG_RESET_PASSKEY);
    }
    return;
  }
  if (proof.kind !== "code" || !owner.totp) {
    throw new ValidationError(SECOND_FACTOR_NEEDED);
  }
  const typed = typeof proof.code === "string" ? proof.code.trim() : "";
  // Wie bei der Anmeldung: gezählt gegen Login-Limit und Kontosperre; eine
  // gesperrte Kontoanmeldung nimmt auch den richtigen Code nicht.
  let reservation: FailureReservation | null = null;
  const attempt = await limiter.attempt(ip, owner.username, async () => {
    reservation = await reserveFailure(db, owner.username);
    if (!reservation) return false;
    return db.transaction(async (tx) => {
      if (/^\d{6}$/.test(typed)) {
        return verifyUserTotp(tx, owner.userId, typed);
      }
      if (!(await redeemRecoveryCode(tx, owner.userId, typed))) return false;
      const left = await countRecoveryCodes(tx, owner.userId);
      await appendSystemLogEntry(tx, {
        kind: "wiederherstellungscode-genutzt",
        actor: owner.username,
        text: `Wiederherstellungscode von „${owner.username}“ beim Zurücksetzen des Passworts genutzt, noch ${left} übrig`,
      });
      return true;
    });
  });
  if (attempt.status === "rate-limited" || !reservation) {
    throw new ValidationError(RATE_LIMITED_MESSAGE);
  }
  if (attempt.result) {
    await releaseFailure(db, reservation);
    return;
  }
  const { lockedNow } = await confirmFailure(db, reservation);
  await appendSystemLogEntry(db, {
    kind: "anmeldung-fehlgeschlagen",
    actor: owner.username,
    text: `Zurücksetzen des Passworts von „${owner.username}“ fehlgeschlagen (zweiter Faktor)`,
    ip: truncatedIp(ip),
  });
  if (lockedNow) {
    await appendSystemLogEntry(db, {
      kind: "anmeldung-gesperrt",
      actor: owner.username,
      text: `Passwort-Anmeldung von „${owner.username}“ nach ${LOCK_AFTER_FAILURES} Fehlversuchen für ${LOCK_DURATION_MS / 60_000} Minuten gesperrt`,
      ip: truncatedIp(ip),
    });
  }
  throw new ValidationError(WRONG_RESET_CODE);
}

/** Löscht Rücksetzlinks, die älter als einen Tag sind. */
export async function pruneResetLinks(db: Queryable): Promise<void> {
  await db.query(
    "DELETE FROM password_reset_links WHERE created_at < now() - interval '1 day'",
  );
}

const greeting = (firstName: string | null) =>
  firstName ? `Hallo ${firstName},` : "Hallo,";

/** Die Nachricht mit dem Rücksetzlink. */
export function resetMailText(input: {
  firstName: string | null;
  username: string;
  url: string;
}): string {
  return [
    greeting(input.firstName),
    "",
    "für dein Konto in der Einsatz-Anwendung wurde ein neues Passwort angefordert. Über diesen Link setzt du es:",
    "",
    input.url,
    "",
    `Dein Nutzername: ${input.username}`,
    `Der Link gilt einmal und ${PASSWORD_RESET_TTL_MS / 60_000} Minuten lang.`,
    "",
    "Wenn du das nicht warst, kannst du diese Nachricht ignorieren. Dein Passwort bleibt dann unverändert.",
  ].join("\n");
}

/** Die Nachricht nach einer Änderung des Passworts. */
export function passwordChangedMailText(input: {
  firstName: string | null;
  username: string;
  at: Date;
}): string {
  const when = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "long",
    timeStyle: "short",
  }).format(input.at);
  return [
    greeting(input.firstName),
    "",
    `das Passwort deines Kontos „${input.username}“ in der Einsatz-Anwendung wurde am ${when} Uhr geändert.`,
    "",
    "Warst du das nicht, melde dich bitte gleich bei der Führung oder beim Admin.",
  ].join("\n");
}

/**
 * Sagt der Person per E-Mail, dass ihr Passwort geändert wurde, wenn sie eine
 * Adresse hat und der Versand eingerichtet ist. Wirft nicht: Ein Fehler beim
 * Versand macht die Änderung nicht rückgängig.
 */
export async function notifyPasswordChanged(
  db: Queryable,
  userId: string,
  send: SendMail = sendOverSmtp,
  now: Date = new Date(),
): Promise<void> {
  try {
    const config = usableSmtp();
    if (!config) return;
    const { rows } = await db.query<{
      username: string;
      first_name: string | null;
      email: string | null;
    }>("SELECT username, first_name, email FROM users WHERE id = $1", [userId]);
    const user = rows[0];
    if (!user?.email) return;
    await send(config, {
      from: config.from,
      to: [user.email],
      subject: "Passwort geändert – Einsatz-Anwendung",
      text: passwordChangedMailText({
        firstName: user.first_name,
        username: user.username,
        at: now,
      }),
      attachments: [],
    });
  } catch (error) {
    console.error("Hinweis auf geändertes Passwort nicht verschickt:", error);
  }
}
