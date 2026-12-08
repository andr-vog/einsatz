import { type SendMail, sendOverSmtp } from "@/server/archive/archive-mail";
import type { Db, Queryable } from "@/server/db/db";
import { isMailAddress } from "@/server/mail/smtp-config";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { confirmCurrentPassword } from "./account-admin";
import { usableSmtp } from "./password-reset";
import type { LoginRateLimiter } from "./rate-limit";

/**
 * Die E-Mail-Adresse eines persönlichen Kontos (Spezifikation 26): für
 * Einladung, Rücksetzlink und Hinweise. Helfer pflegen Admin und Führung auf
 * der Seite „Helfer“, Admin und Führung der Admin unter „Nutzer“; jede Person
 * ändert ihre eigene unter „Konto“, mit dem aktuellen Passwort. Eine neue
 * Adresse gilt sofort; die bisherige bekommt einen Hinweis.
 */

/** Eine gültige Adresse oder null für „keine“; wirft bei Unsinn. */
export function parseEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") {
    throw new ValidationError("Ungültige E-Mail-Adresse.");
  }
  const email = raw.trim();
  if (!email) return null;
  if (!isMailAddress(email)) {
    throw new ValidationError(`„${email}“ ist keine E-Mail-Adresse.`);
  }
  return email;
}

/** Die hinterlegte Adresse eines Kontos, sonst null. */
export async function findEmail(
  db: Queryable,
  userId: string,
): Promise<string | null> {
  const { rows } = await db.query<{ email: string | null }>(
    "SELECT email FROM users WHERE id = $1",
    [userId],
  );
  return rows[0]?.email ?? null;
}

interface Changed {
  username: string;
  firstName: string | null;
  previous: string | null;
  email: string | null;
}

async function storeEmail(
  db: Db,
  userId: string,
  email: string | null,
  actor: string,
  roles: readonly string[],
): Promise<Changed | null> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      username: string;
      first_name: string | null;
      email: string | null;
    }>(
      `SELECT username, first_name, email FROM users
        WHERE id = $1 AND role = ANY($2::text[]) FOR UPDATE`,
      [userId, roles],
    );
    const user = rows[0];
    if (!user) throw new ValidationError("Konto nicht gefunden.");
    if (user.email === email) return null;
    await tx.query("UPDATE users SET email = $2 WHERE id = $1", [
      userId,
      email,
    ]);
    const self = actor === user.username;
    await appendSystemLogEntry(tx, {
      kind: "nutzer-email-geändert",
      actor,
      text: `E-Mail-Adresse von „${user.username}“ ${email ? "geändert" : "entfernt"}${self ? " (selbst)" : ""}`,
    });
    return {
      username: user.username,
      firstName: user.first_name,
      previous: user.email,
      email,
    };
  });
}

/**
 * Setzt die Adresse eines Admin- oder Führungskontos (Admin, unter „Nutzer“).
 * Liefert die Änderung, damit die bisherige Adresse einen Hinweis bekommt;
 * null, wenn sich nichts geändert hat.
 */
export async function setAccountEmail(
  db: Db,
  userId: unknown,
  raw: unknown,
  actor: string,
): Promise<Changed | null> {
  assertUuid(userId);
  return storeEmail(db, userId, parseEmail(raw), actor, ["admin", "fuehrung"]);
}

/**
 * Ändert die eigene Adresse, nach Bestätigung des aktuellen Passworts
 * (gezählt wie bei der Anmeldung). Liefert die Änderung oder null.
 */
export async function changeOwnEmail(
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  userId: string,
  currentPassword: string,
  raw: unknown,
): Promise<Changed | null> {
  const email = parseEmail(raw);
  const user = await confirmCurrentPassword(
    db,
    limiter,
    ip,
    userId,
    currentPassword,
  );
  return storeEmail(db, userId, email, user.username, [
    "admin",
    "fuehrung",
    "helfer",
  ]);
}

/** Die Nachricht an die bisherige Adresse. */
export function emailChangedMailText(input: {
  firstName: string | null;
  username: string;
  removed: boolean;
}): string {
  return [
    input.firstName ? `Hallo ${input.firstName},` : "Hallo,",
    "",
    input.removed
      ? `die E-Mail-Adresse deines Kontos „${input.username}“ in der Einsatz-Anwendung wurde entfernt.`
      : `die E-Mail-Adresse deines Kontos „${input.username}“ in der Einsatz-Anwendung wurde geändert. Nachrichten wie „Passwort vergessen“ gehen ab jetzt an die neue Adresse.`,
    "",
    "Warst du das nicht, melde dich bitte gleich bei der Führung oder beim Admin.",
  ].join("\n");
}

/**
 * Sagt der bisherigen Adresse, dass sie nicht mehr gilt. Wirft nicht: Ein
 * Fehler beim Versand macht die Änderung nicht rückgängig.
 */
export async function notifyEmailChanged(
  change: Changed,
  send: SendMail = sendOverSmtp,
): Promise<void> {
  try {
    const config = usableSmtp();
    if (!config || !change.previous) return;
    await send(config, {
      from: config.from,
      to: [change.previous],
      subject: "E-Mail-Adresse geändert – Einsatz-Anwendung",
      text: emailChangedMailText({
        firstName: change.firstName,
        username: change.username,
        removed: change.email === null,
      }),
      attachments: [],
    });
  } catch (error) {
    console.error("Hinweis auf geänderte Adresse nicht verschickt:", error);
  }
}
