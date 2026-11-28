import { generateSecret, generateURI, verifySync } from "otplib";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, ValidationError } from "@/server/validation";
import {
  countRecoveryCodes,
  deleteRecoveryCodes,
  replaceRecoveryCodes,
} from "./recovery-codes";
import { openSecret, sealSecret } from "./secret-box";
import { deleteSessionsForUser } from "./sessions";
import { twoFactorRequired } from "./two-factor";
import type { Role } from "./users";

const DEFAULT_ISSUER = "Einsatz (DRK)";
/** ±1 Zeitschritt von 30 Sekunden, wie Authenticator-Apps es erwarten. */
const TOLERANCE_SECONDS = 30;

/** Unter diesem Namen erscheint der Eintrag in der Authenticator-App. */
export const totpIssuer = (): string =>
  process.env.TOTP_ISSUER || DEFAULT_ISSUER;

const WRONG_CODE =
  "Der Code stimmt nicht. Bitte den aktuellen Code der App eingeben.";

const isCode = (code: unknown): code is string =>
  typeof code === "string" && /^\d{6}$/.test(code);

const epochOf = (now: Date) => Math.floor(now.getTime() / 1000);

/**
 * Beginnt die Einrichtung: ein neues Geheimnis, verschlüsselt vorgemerkt, bis
 * ein Code es bestätigt. Eine frühere, unbestätigte Einrichtung verfällt.
 */
export async function startTotpEnrollment(
  db: Queryable,
  userId: string,
): Promise<{ secret: string; uri: string }> {
  const secret = generateSecret();
  const { rows } = await db.query<{ username: string }>(
    "UPDATE users SET totp_pending_secret = $2 WHERE id = $1 RETURNING username",
    [userId, sealSecret(secret)],
  );
  if (!rows[0]) throw new ValidationError("Nutzer nicht gefunden.");
  return {
    secret,
    uri: generateURI({ issuer: totpIssuer(), label: rows[0].username, secret }),
  };
}

/**
 * Wie {@link startTotpEnrollment}, nutzt aber ein schon vorgemerktes
 * Geheimnis weiter, damit eine erneut geladene Seite denselben QR-Code zeigt.
 */
export async function pendingTotpEnrollment(
  db: Queryable,
  userId: string,
): Promise<{ secret: string; uri: string }> {
  const { rows } = await db.query<{
    username: string;
    totp_pending_secret: string | null;
  }>("SELECT username, totp_pending_secret FROM users WHERE id = $1", [userId]);
  const pending = rows[0]?.totp_pending_secret;
  if (!pending) return startTotpEnrollment(db, userId);
  const secret = openSecret(pending);
  return {
    secret,
    uri: generateURI({ issuer: totpIssuer(), label: rows[0].username, secret }),
  };
}

/**
 * Bestätigt die Einrichtung mit einem Code aus der App: TOTP ist danach an,
 * die zehn Wiederherstellungscodes kommen einmalig zurück, und das
 * Systemprotokoll hält es fest.
 */
export async function confirmTotpEnrollment(
  db: Db,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      username: string;
      totp_pending_secret: string | null;
    }>(
      "SELECT username, totp_pending_secret FROM users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    const pending = rows[0]?.totp_pending_secret;
    if (!pending) {
      throw new ValidationError("Die Einrichtung ist nicht gestartet.");
    }
    const step = checkCode(openSecret(pending), code, null, now);
    if (step === null) throw new ValidationError(WRONG_CODE);
    await tx.query(
      `UPDATE users
          SET totp_secret = totp_pending_secret, totp_pending_secret = NULL,
              totp_enabled_at = $2, totp_last_step = $3
        WHERE id = $1`,
      [userId, now.toISOString(), step],
    );
    const codes = await replaceRecoveryCodes(tx, userId);
    await appendSystemLogEntry(tx, {
      kind: "2fa-eingerichtet",
      actor: rows[0].username,
      text: `Zwei-Faktor-Anmeldung (TOTP) für „${rows[0].username}“ eingerichtet`,
    });
    return codes;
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
  const step = checkCode(openSecret(sealed), code, lastStep, now);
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
    `UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL,
            totp_enabled_at = NULL, totp_last_step = NULL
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
 * TOTP und Wiederherstellungscodes werden gelöscht, alle Sitzungen und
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
    await deleteSessionsForUser(tx, id);
    await tx.query("DELETE FROM login_challenges WHERE user_id = $1", [id]);
    await appendSystemLogEntry(tx, {
      kind: "2fa-zurückgesetzt",
      actor: actor.username,
      text: `Zwei-Faktor-Anmeldung von „${username}“ zurückgesetzt`,
    });
  });
}
