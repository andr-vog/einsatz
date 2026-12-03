import { generateSecret, generateURI, verifySync } from "otplib";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import { lockedUntil } from "./account-lock";
import {
  claimChallengeAttempt,
  deleteChallenge,
  hashChallengeToken,
} from "./login-challenges";
import { passkeysRemovedNote, removeAllPasskeys } from "./passkeys";
import {
  countRecoveryCodes,
  deleteRecoveryCodes,
  replaceRecoveryCodes,
} from "./recovery-codes";
import { openSecret, sealSecret } from "./secret-box";
import { hashSessionToken, revokeLoginsOfUser } from "./sessions";
import { twoFactorRequired } from "./two-factor";
import type { Role } from "./users";

const DEFAULT_ISSUER = "Einsatz (DRK)";
/** ±1 Zeitschritt von 30 Sekunden, wie Authenticator-Apps es erwarten. */
const TOLERANCE_SECONDS = 30;

/** Unter diesem Namen erscheint der Eintrag in der Authenticator-App. */
export const totpIssuer = (): string =>
  process.env.TOTP_ISSUER || DEFAULT_ISSUER;

const isCode = (code: unknown): code is string =>
  typeof code === "string" && /^\d{6}$/.test(code);

const epochOf = (now: Date) => Math.floor(now.getTime() / 1000);

/**
 * Wem eine begonnene Einrichtung gehört: der Vor-Anmeldung bei der
 * Pflicht-Einrichtung oder der Sitzung auf der Kontoseite, jeweils ihr
 * Token. Das vorgemerkte Geheimnis sieht nur sie, und es verfällt mit ihr.
 */
export type EnrollmentOwner = { challenge: string } | { session: string };

/**
 * Der Kontext, an den ein verschlüsseltes Geheimnis gebunden ist: Spalte und
 * Nutzer. Kopiert in eine andere Zeile oder Spalte, lässt es sich nicht mehr
 * öffnen.
 */
const secretContext = (
  column:
    | "users.totp_secret"
    | "login_challenges.totp_pending_secret"
    | "sessions.totp_pending_secret",
  userId: string,
) => `${column}:${userId}`;

const pendingColumn = (owner: EnrollmentOwner) =>
  "challenge" in owner
    ? "login_challenges.totp_pending_secret"
    : "sessions.totp_pending_secret";

/** So lange gilt eine auf der Kontoseite begonnene Einrichtung. */
export const SESSION_ENROLLMENT_TTL_MS = 15 * 60_000;

interface PendingRow {
  user_id: string;
  username: string;
  pending: string | null;
}

/** Die Einrichtung des Eigentümers, falls er noch gilt; ohne Geheimnis `pending: null`. */
async function pendingOf(
  db: Queryable,
  owner: EnrollmentOwner,
  now: Date,
): Promise<PendingRow | null> {
  const { rows } =
    "challenge" in owner
      ? await db.query<PendingRow>(
          `SELECT c.user_id, u.username, c.totp_pending_secret AS pending
             FROM login_challenges c JOIN users u ON u.id = c.user_id
            WHERE c.token_hash = $1 AND c.purpose = 'einrichtung'
              AND c.expires_at > $2 AND NOT c.totp_confirmed
              AND u.deactivated_at IS NULL`,
          [hashChallengeToken(owner.challenge), now.toISOString()],
        )
      : await db.query<PendingRow>(
          `SELECT s.user_id, u.username,
                  CASE WHEN s.totp_pending_expires_at > $2
                       THEN s.totp_pending_secret END AS pending
             FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = $1`,
          [hashSessionToken(owner.session), now.toISOString()],
        );
  return rows[0] ?? null;
}

/** Merkt ein neues Geheimnis beim Eigentümer vor, verschlüsselt. */
async function storePending(
  db: Queryable,
  owner: EnrollmentOwner,
  sealed: string,
  now: Date,
): Promise<void> {
  if ("challenge" in owner) {
    await db.query(
      "UPDATE login_challenges SET totp_pending_secret = $2 WHERE token_hash = $1",
      [hashChallengeToken(owner.challenge), sealed],
    );
  } else {
    await db.query(
      `UPDATE sessions
          SET totp_pending_secret = $2, totp_pending_expires_at = $3
        WHERE token_hash = $1`,
      [
        hashSessionToken(owner.session),
        sealed,
        new Date(now.getTime() + SESSION_ENROLLMENT_TTL_MS).toISOString(),
      ],
    );
  }
}

const enrollmentExpired = () =>
  new ValidationError(
    "Die Einrichtung ist abgelaufen. Bitte die Seite neu laden und neu beginnen.",
  );

/**
 * Die Einrichtung des Eigentümers: das schon vorgemerkte Geheimnis, damit
 * eine neu geladene Seite denselben QR-Code zeigt, sonst ein neues aus
 * `newSecret` (Standard: zufällig; ein festes nur für die Testkonten der
 * Entwicklung, `npm run dev:seed`). Jede neue Vor-Anmeldung und jede neue
 * Sitzung beginnt mit einem eigenen.
 */
export async function pendingTotpEnrollment(
  db: Queryable,
  owner: EnrollmentOwner,
  now: Date = new Date(),
  newSecret: () => string = generateSecret,
): Promise<{ secret: string; uri: string }> {
  const row = await pendingOf(db, owner, now);
  if (!row) throw enrollmentExpired();
  let secret: string;
  if (row.pending) {
    secret = openSecret(
      row.pending,
      secretContext(pendingColumn(owner), row.user_id),
    );
  } else {
    secret = newSecret();
    await storePending(
      db,
      owner,
      sealSecret(secret, secretContext(pendingColumn(owner), row.user_id)),
      now,
    );
  }
  return {
    secret,
    uri: generateURI({ issuer: totpIssuer(), label: row.username, secret }),
  };
}

export type EnrollmentResult =
  | { status: "ok"; recoveryCodes: string[] }
  | { status: "invalid" }
  | { status: "expired" }
  | { status: "locked" };

/**
 * Bestätigt die Einrichtung mit einem Code aus der App: TOTP ist danach an,
 * die zehn Wiederherstellungscodes kommen einmalig zurück, und das
 * Systemprotokoll hält es fest. Bei der Anmeldung zählt jeder Versuch an der
 * Vor-Anmeldung, bevor er geprüft wird, und während einer Kontosperre gilt
 * kein Code. Ein schon eingerichtetes TOTP wird nie ersetzt.
 */
export async function confirmTotpEnrollment(
  db: Db,
  owner: EnrollmentOwner,
  code: string,
  now: Date = new Date(),
): Promise<EnrollmentResult> {
  return db.transaction(async (tx) => {
    let userId: string;
    let lastAttempt = false;
    if ("challenge" in owner) {
      const claimed = await claimChallengeAttempt(
        tx,
        owner.challenge,
        "einrichtung",
        now,
      );
      if (!claimed) return { status: "expired" };
      if (await lockedUntil(tx, claimed.username, now)) {
        await deleteChallenge(tx, owner.challenge);
        return { status: "locked" };
      }
      userId = claimed.userId;
      lastAttempt = claimed.lastAttempt;
    } else {
      const { rows } = await tx.query<{ user_id: string }>(
        "SELECT user_id FROM sessions WHERE token_hash = $1",
        [hashSessionToken(owner.session)],
      );
      if (!rows[0]) return { status: "expired" };
      userId = rows[0].user_id;
      // Wie bei der Anmeldung: Versuche eines Kontos nacheinander.
      await tx.query("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", [userId]);
    }
    const row = await pendingOf(tx, owner, now);
    if (!row?.pending || (await hasTotp(tx, userId))) {
      if ("challenge" in owner) await deleteChallenge(tx, owner.challenge);
      return { status: "expired" };
    }
    const secret = openSecret(
      row.pending,
      secretContext(pendingColumn(owner), userId),
    );
    const step = checkCode(secret, code, null, now);
    if (step === null) {
      if (lastAttempt && "challenge" in owner) {
        await deleteChallenge(tx, owner.challenge);
        return { status: "expired" };
      }
      return { status: "invalid" };
    }
    await tx.query(
      `UPDATE users
          SET totp_secret = $2, totp_enabled_at = $3, totp_last_step = $4
        WHERE id = $1`,
      [
        userId,
        sealSecret(secret, secretContext("users.totp_secret", userId)),
        now.toISOString(),
        step,
      ],
    );
    if ("challenge" in owner) {
      await tx.query(
        `UPDATE login_challenges
            SET totp_pending_secret = NULL, totp_confirmed = true
          WHERE token_hash = $1`,
        [hashChallengeToken(owner.challenge)],
      );
    } else {
      await tx.query(
        `UPDATE sessions
            SET totp_pending_secret = NULL, totp_pending_expires_at = NULL
          WHERE token_hash = $1`,
        [hashSessionToken(owner.session)],
      );
    }
    const recoveryCodes = await replaceRecoveryCodes(tx, userId);
    await appendSystemLogEntry(tx, {
      kind: "2fa-eingerichtet",
      actor: row.username,
      text: `Zwei-Faktor-Anmeldung (TOTP) für „${row.username}“ eingerichtet`,
    });
    return { status: "ok", recoveryCodes };
  });
}

export async function hasTotp(db: Queryable, userId: string): Promise<boolean> {
  const { rows } = await db.query(
    "SELECT 1 FROM users WHERE id = $1 AND totp_secret IS NOT NULL",
    [userId],
  );
  return rows.length > 0;
}

/**
 * Prüft einen Code gegen das eingerichtete TOTP des Nutzers. Ein Code gilt
 * nur einmal: Der genutzte Zeitschritt wird gemerkt, kein älterer und kein
 * gleicher gilt danach noch.
 */
export async function verifyUserTotp(
  db: Queryable,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!isCode(code)) return false;
  const { rows } = await db.query<{
    totp_secret: string | null;
    totp_last_step: string | null;
  }>("SELECT totp_secret, totp_last_step FROM users WHERE id = $1", [userId]);
  const sealed = rows[0]?.totp_secret;
  if (!sealed) return false;
  const lastStep =
    rows[0].totp_last_step === null ? null : Number(rows[0].totp_last_step);
  const step = checkCode(
    openSecret(sealed, secretContext("users.totp_secret", userId)),
    code,
    lastStep,
    now,
  );
  if (step === null) return false;
  // Nur der erste von zwei gleichzeitigen Versuchen mit demselben Code zählt.
  const updated = await db.query(
    `UPDATE users SET totp_last_step = $2
      WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)
      RETURNING 1`,
    [userId, step],
  );
  return updated.rows.length > 0;
}

/** Der Zeitschritt eines gültigen Codes, sonst `null`. */
function checkCode(
  secret: string,
  code: string,
  afterStep: number | null,
  now: Date,
): number | null {
  if (!isCode(code)) return null;
  try {
    const result = verifySync({
      secret,
      token: code,
      epoch: epochOf(now),
      epochTolerance: TOLERANCE_SECONDS,
      ...(afterStep === null ? {} : { afterTimeStep: afterStep }),
    });
    return result.valid && "timeStep" in result ? result.timeStep : null;
  } catch {
    // otplib wirft, wenn der zuletzt genutzte Zeitschritt nach dem jetzigen
    // Fenster liegt (etwa nach einer zurückgestellten Uhr): kein gültiger Code.
    return null;
  }
}

export interface TotpStatus {
  enabled: boolean;
  enabledAt: Date | null;
  recoveryCodesLeft: number;
}

export async function totpStatus(
  db: Queryable,
  userId: string,
): Promise<TotpStatus> {
  const { rows } = await db.query<{ totp_enabled_at: Date | null }>(
    "SELECT totp_enabled_at FROM users WHERE id = $1 AND totp_secret IS NOT NULL",
    [userId],
  );
  const enabledAt = rows[0]?.totp_enabled_at ?? null;
  return {
    enabled: rows.length > 0,
    enabledAt: enabledAt ? new Date(enabledAt) : null,
    recoveryCodesLeft: await countRecoveryCodes(db, userId),
  };
}

/**
 * Ersetzt die Wiederherstellungscodes, wenn ein gültiger TOTP-Code es
 * bestätigt; ohne gültigen Code `null`.
 */
export async function regenerateRecoveryCodes(
  db: Db,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<string[] | null> {
  if (!(await verifyUserTotp(db, userId, code, now))) return null;
  return db.transaction(async (tx) => {
    const codes = await replaceRecoveryCodes(tx, userId);
    const username = await usernameOf(tx, userId);
    await appendSystemLogEntry(tx, {
      kind: "wiederherstellungscodes-erzeugt",
      actor: username,
      text: `Neue Wiederherstellungscodes für „${username}“ erzeugt`,
    });
    return codes;
  });
}

/**
 * Schaltet TOTP mit einem gültigen Code ab, nur wo der zweite Faktor keine
 * Pflicht ist; liefert, ob der Code stimmte. Wo er Pflicht ist, kann nur ein
 * Admin TOTP zurücksetzen.
 */
export async function disableTotp(
  db: Db,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<boolean> {
  const { rows } = await db.query<{ role: Role }>(
    "SELECT role FROM users WHERE id = $1",
    [userId],
  );
  if (!rows[0]) throw new ValidationError("Nutzer nicht gefunden.");
  if (await twoFactorRequired(db, rows[0].role)) {
    throw new ValidationError(
      "Für dieses Konto ist die Zwei-Faktor-Anmeldung Pflicht; abschalten kann sie nur ein Admin per Zurücksetzen.",
    );
  }
  if (!(await verifyUserTotp(db, userId, code, now))) return false;
  await db.transaction(async (tx) => {
    const username = await clearTotp(tx, userId);
    await appendSystemLogEntry(tx, {
      kind: "2fa-abgeschaltet",
      actor: username,
      text: `Zwei-Faktor-Anmeldung (TOTP) für „${username}“ abgeschaltet`,
    });
  });
  return true;
}

/** Löscht TOTP und Wiederherstellungscodes eines Nutzers; liefert seinen Namen. */
export async function clearTotp(
  tx: Queryable,
  userId: string,
): Promise<string> {
  await tx.query(
    `UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL,
            totp_last_step = NULL
      WHERE id = $1`,
    [userId],
  );
  await deleteRecoveryCodes(tx, userId);
  return usernameOf(tx, userId);
}

async function usernameOf(db: Queryable, userId: string): Promise<string> {
  const { rows } = await db.query<{ username: string }>(
    "SELECT username FROM users WHERE id = $1",
    [userId],
  );
  return rows[0]?.username ?? "";
}

/**
 * Setzt die Zwei-Faktor-Anmeldung eines anderen Kontos zurück (Admin):
 * TOTP, Wiederherstellungscodes und Passkeys werden gelöscht, alle Sitzungen und
 * Vor-Anmeldungen enden. Wo der zweite Faktor Pflicht ist, wird er bei der
 * nächsten Anmeldung neu eingerichtet.
 */
export async function resetTwoFactor(
  db: Db,
  id: string,
  actor: { id: string; username: string },
): Promise<void> {
  assertUuid(id);
  if (id === actor.id) {
    throw new ValidationError(
      "Die eigene Zwei-Faktor-Anmeldung lässt sich nicht zurücksetzen.",
    );
  }
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ totp_secret: string | null }>(
      "SELECT totp_secret FROM users WHERE id = $1 FOR UPDATE",
      [id],
    );
    if (!rows[0]) throw new ValidationError("Nutzer nicht gefunden.");
    if (!rows[0].totp_secret) {
      throw new ValidationError(
        "Für dieses Konto ist keine Zwei-Faktor-Anmeldung eingerichtet.",
      );
    }
    const username = await clearTotp(tx, id);
    await revokeLoginsOfUser(tx, id);
    const removed = await removeAllPasskeys(tx, id);
    await appendSystemLogEntry(tx, {
      kind: "2fa-zurückgesetzt",
      actor: actor.username,
      text: `Zwei-Faktor-Anmeldung von „${username}“ zurückgesetzt${passkeysRemovedNote(removed)}`,
    });
  });
}
