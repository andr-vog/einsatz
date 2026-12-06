import { createHash, randomBytes } from "node:crypto";
import {
  failureReason,
  type SendMail,
  sendOverSmtp,
} from "@/server/archive/archive-mail";
import { assertPasswordPolicy, hashPassword } from "@/server/auth/password";
import { revokeLoginsOfUser } from "@/server/auth/sessions";
import type { Db, Queryable } from "@/server/db/db";
import {
  mailProblem,
  type SmtpConfig,
  smtpConfig,
} from "@/server/mail/smtp-config";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { findHelfer, HELFER_NOT_FOUND } from "./helfer";

/** So lange gilt eine Einladung (Spezifikation 24). */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60_000;

export const INVITATION_INVALID =
  "Diese Einladung gilt nicht (mehr). Bitte bei der Führung eine neue erfragen.";
export const MAIL_NOT_CONFIGURED =
  "Der Versand per E-Mail ist nicht eingerichtet. Bitte den Link weitergeben.";
export const NO_MAIL_ADDRESS =
  "Für diesen Helfer ist keine E-Mail-Adresse hinterlegt.";

/** Wem eine gültige Einladung gehört. */
export interface InvitationOwner {
  userId: string;
  username: string;
  firstName: string;
  expiresAt: Date;
}

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/**
 * Erzeugt eine Einladung für einen aktiven Helfer: ein Einmallink, 7 Tage
 * gültig. Frühere offene Einladungen verfallen damit. Gilt auch für Helfer,
 * die schon einen Zugang haben (Passwort vergessen). Liefert den Token, der
 * nur hier im Klartext vorkommt.
 */
export async function createInvitation(
  db: Db,
  userId: unknown,
  actor: string,
  options: { mailedTo?: string; now?: Date } = {},
): Promise<{ token: string; expiresAt: Date }> {
  assertUuid(userId);
  const now = options.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ username: string; active: boolean }>(
      `SELECT username, deactivated_at IS NULL AS active
         FROM users WHERE id = $1 AND role = 'helfer' FOR UPDATE`,
      [userId],
    );
    const helfer = rows[0];
    if (!helfer) throw new ValidationError(HELFER_NOT_FOUND);
    if (!helfer.active)
      throw new ValidationError("Der Helfer ist deaktiviert.");
    await tx.query(
      "DELETE FROM invitations WHERE user_id = $1 AND used_at IS NULL",
      [userId],
    );
    await tx.query(
      `INSERT INTO invitations (token_hash, user_id, created_by, expires_at, mailed_to)
       VALUES ($1, $2, $3, $4, $5)`,
      [hashToken(token), userId, actor, expiresAt, options.mailedTo ?? null],
    );
    await appendSystemLogEntry(tx, {
      kind: "helfer-eingeladen",
      actor,
      text: `Einladung für „${helfer.username}“ ${options.mailedTo ? "per E-Mail verschickt" : "erzeugt"}, gültig 7 Tage`,
    });
  });
  return { token, expiresAt };
}

/** Wem die Einladung gehört, solange sie gilt; sonst null. */
export async function findInvitation(
  db: Queryable,
  token: unknown,
): Promise<InvitationOwner | null> {
  if (typeof token !== "string" || token.length > 100) return null;
  const { rows } = await db.query<{
    user_id: string;
    username: string;
    first_name: string;
    expires_at: Date;
  }>(
    `SELECT i.user_id, u.username, u.first_name, i.expires_at
       FROM invitations i JOIN users u ON u.id = i.user_id
      WHERE i.token_hash = $1 AND i.used_at IS NULL AND i.expires_at > now()
        AND u.deactivated_at IS NULL AND u.role = 'helfer'`,
    [hashToken(token)],
  );
  const row = rows[0];
  return row
    ? {
        userId: row.user_id,
        username: row.username,
        firstName: row.first_name,
        expiresAt: new Date(row.expires_at),
      }
    : null;
}

/**
 * Löst die Einladung ein: Der Helfer setzt sein Passwort und hat ab jetzt
 * einen Zugang. Die Einladung gilt danach nicht mehr; frühere Sitzungen des
 * Kontos enden. Liefert das Konto, das sich jetzt anmelden darf.
 */
export async function redeemInvitation(
  db: Db,
  token: unknown,
  password: unknown,
): Promise<{ id: string; username: string }> {
  const owner = await findInvitation(db, token);
  if (!owner || typeof token !== "string") {
    throw new ValidationError(INVITATION_INVALID);
  }
  if (typeof password !== "string") {
    throw new ValidationError("Bitte ein Passwort eingeben.");
  }
  assertPasswordPolicy(password, owner.username);
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const { rows } = await tx.query(
      `UPDATE invitations SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
        RETURNING user_id`,
      [hashToken(token)],
    );
    if (rows.length === 0) throw new ValidationError(INVITATION_INVALID);
    const { rows: updated } = await tx.query(
      `UPDATE users SET password_hash = $2, password_change_required = false,
              access_since = coalesce(access_since, now())
        WHERE id = $1 AND role = 'helfer' AND deactivated_at IS NULL
        RETURNING id`,
      [owner.userId, passwordHash],
    );
    if (updated.length === 0) throw new ValidationError(INVITATION_INVALID);
    await revokeLoginsOfUser(tx, owner.userId);
    await appendSystemLogEntry(tx, {
      kind: "helfer-einladung-eingelöst",
      actor: owner.username,
      text: `Einladung von „${owner.username}“ eingelöst, Passwort gesetzt`,
    });
  });
  return { id: owner.userId, username: owner.username };
}

/** Die Nachricht mit dem Einladungslink. */
export function invitationMailText(input: {
  firstName: string;
  username: string;
  url: string;
  expiresAt: Date;
}): string {
  const until = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "long",
  }).format(input.expiresAt);
  return [
    `Hallo ${input.firstName},`,
    "",
    "du bist zur Einsatz-Anwendung eingeladen. Über diesen Link setzt du dein Passwort:",
    "",
    input.url,
    "",
    `Dein Nutzername: ${input.username}`,
    `Der Link gilt einmal und bis zum ${until}.`,
    "",
    "Wenn du diese Nachricht nicht erwartet hast, kannst du sie ignorieren.",
  ].join("\n");
}

/**
 * Lädt einen Helfer per E-Mail ein: erzeugt die Einladung und schickt den
 * Link an seine hinterlegte Adresse. Scheitert der Versand, gilt die
 * Einladung nicht.
 */
export async function mailInvitation(
  db: Db,
  userId: unknown,
  actor: string,
  origin: string,
  send: SendMail = sendOverSmtp,
): Promise<void> {
  assertUuid(userId);
  const helfer = await findHelfer(db, userId);
  if (!helfer) throw new ValidationError(HELFER_NOT_FOUND);
  if (!helfer.email) throw new ValidationError(NO_MAIL_ADDRESS);
  let config: SmtpConfig | null;
  try {
    config = smtpConfig();
  } catch {
    throw new ValidationError(mailProblem() ?? MAIL_NOT_CONFIGURED);
  }
  if (!config) throw new ValidationError(MAIL_NOT_CONFIGURED);
  const { token, expiresAt } = await createInvitation(db, userId, actor, {
    mailedTo: helfer.email,
  });
  try {
    await send(config, {
      from: config.from,
      to: [helfer.email],
      subject: "Einladung zur Einsatz-Anwendung",
      text: invitationMailText({
        firstName: helfer.firstName,
        username: helfer.username,
        url: `${origin}/einladung/${token}`,
        expiresAt,
      }),
      attachments: [],
    });
  } catch (error) {
    await db.query(
      "DELETE FROM invitations WHERE token_hash = $1 AND used_at IS NULL",
      [hashToken(token)],
    );
    throw new ValidationError(
      `Der Versand ist fehlgeschlagen: ${failureReason(error)}`,
    );
  }
}
