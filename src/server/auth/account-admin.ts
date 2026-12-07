import { randomBytes } from "node:crypto";
import { isDeviceKind } from "@/devices/device-kinds";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { truncatedIp } from "@/server/http/ip-address";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertUuid, trimmedText, ValidationError } from "@/server/validation";
import {
  confirmFailure,
  type FailureReservation,
  LOCK_AFTER_FAILURES,
  LOCK_DURATION_MS,
  releaseFailure,
  reserveFailure,
} from "./account-lock";
import { endAssignmentsOf } from "./frame-operation-members";
import {
  deletePasskey,
  passkeysRemovedNote,
  removeAllPasskeys,
} from "./passkeys";
import { assertPasswordPolicy, hashPassword, verifyPassword } from "./password";
import { isRole, roleLabel } from "./permissions";
import { type LoginRateLimiter, RATE_LIMITED_MESSAGE } from "./rate-limit";
import { revokeLoginsOfUser } from "./sessions";
import {
  countAdmins,
  findUserById,
  insertUser,
  type Role,
  setUserActive,
  type User,
  updateUserPasswordHash,
  updateUserRole,
} from "./users";

/**
 * Legt ein Konto an und hält es im Systemprotokoll fest; `actor` ist der
 * anlegende Admin, beim Erst-Admin aus dem Seed niemand.
 */
export async function createAccount(
  db: Db,
  input: {
    username: string;
    password: string;
    role: Role;
    /** Für ein Funktionskonto seine Art; ohne Angabe eine Anzeige. */
    deviceKind?: unknown;
  },
  actor: string | null = null,
): Promise<User> {
  assertRole(input.role);
  const deviceKind = input.deviceKind ?? "anzeige";
  if (input.role === "funktion" && !isDeviceKind(deviceKind)) {
    throw new ValidationError("Unbekannte Geräteart.");
  }
  if (input.role === "helfer") throw new ValidationError(HELFER_ELSEWHERE);
  const username = trimmedText(
    input.username,
    "Der Nutzername",
    MAX_USERNAME_LENGTH,
  );
  if (!username)
    throw new ValidationError("Der Nutzername darf nicht leer sein.");
  // Einsatzleiter mobil und Funktionskonten melden sich nur per Passkey an:
  // ein Passwort, das niemand kennt, statt eines Start-Passworts.
  const passkeyOnly = isPasskeyOnly(input.role);
  if (!passkeyOnly) {
    assertPasswordText(input.password);
    assertPasswordPolicy(input.password, username);
  }
  const passwordHash = await hashPassword(
    passkeyOnly ? randomBytes(32).toString("base64url") : input.password,
  );
  try {
    return await db.transaction(async (tx) => {
      const user = await insertUser(tx, {
        username,
        passwordHash,
        role: input.role,
        // Ein Start-Passwort kennt der Admin; der Nutzer ersetzt es bei der
        // ersten Anmeldung, noch bevor er den zweiten Faktor einrichtet.
        passwordChangeRequired: !passkeyOnly,
        deviceKind: input.role === "funktion" ? String(deviceKind) : undefined,
      });
      await appendSystemLogEntry(tx, {
        kind: "nutzer-angelegt",
        actor,
        text: `Nutzer „${username}“ mit der Rolle ${roleLabel(input.role)} angelegt`,
      });
      return user;
    });
  } catch (err) {
    // Eindeutig ohne Rücksicht auf Groß-/Kleinschreibung: users_username_lower_idx.
    if (isUniqueViolation(err)) {
      throw new ValidationError("Dieser Nutzername ist bereits vergeben.");
    }
    throw err;
  }
}

export const MAX_USERNAME_LENGTH = 200;

/** Rollen, die sich nur per Passkey anmelden, eingerichtet über einen Einrichtungslink. */
export const isPasskeyOnly = (role: Role): boolean =>
  role === "einsatzleiter_mobil" || role === "funktion";

/** Ein Funktionskonto gehört einem Gerät; es wird nie zu einem persönlichen Konto. */
export const FUNCTION_ACCOUNT_FIXED =
  "Ein Funktionskonto behält seine Rolle; für ein anderes Gerät ein neues anlegen.";

/** Helfer haben Namen und Gliederung; sie entstehen und wechseln nur unter „Helfer“. */
export const HELFER_ELSEWHERE =
  "Helfer werden unter „Helfer“ angelegt; ihre Rolle ändert sich hier nicht.";

/**
 * Ändert die Rolle, beendet alle Sitzungen des Nutzers, damit die neue Rolle
 * sofort gilt, und hält den Wechsel im Systemprotokoll fest. Der letzte
 * aktive Admin bleibt Admin.
 */
export async function setRole(
  db: Db,
  id: string,
  role: Role,
  actor: string,
): Promise<void> {
  assertUuid(id);
  assertRole(role);
  await db.transaction(async (tx) => {
    const user = await lockUser(tx, id);
    if (!user) throw userNotFound();
    if (user.role === role) return;
    if (user.role === "helfer" || role === "helfer") {
      throw new ValidationError(HELFER_ELSEWHERE);
    }
    if (user.role === "funktion" || role === "funktion") {
      throw new ValidationError(FUNCTION_ACCOUNT_FIXED);
    }
    if (user.role === "admin") {
      await guardLastAdmin(tx, id, "einer anderen Rolle zugeordnet");
    }
    await updateUserRole(tx, id, role);
    await revokeLoginsOfUser(tx, id);
    const removed = await removeAllPasskeys(tx, id);
    // Zuweisungen gelten nur für Mitarbeit; kommt die Rolle zurück, muss
    // Führung neu zuweisen.
    if (user.role === "mitarbeit") {
      await endAssignmentsOf(tx, id, actor, "Rolle geändert");
    }
    await appendSystemLogEntry(tx, {
      kind: "nutzer-rolle-geändert",
      actor,
      text: `Rolle von „${user.username}“ von ${roleLabel(user.role)} auf ${roleLabel(role)} geändert${passkeysRemovedNote(removed)}`,
    });
  });
}

const userNotFound = () => new ValidationError("Nutzer nicht gefunden.");

/**
 * Entfernt einen Passkey eines anderen Kontos (Admin), etwa wenn ein Gerät
 * verloren ging. Alle Sitzungen des Kontos enden, damit auch eine Anmeldung
 * auf dem verlorenen Gerät nicht weiterläuft.
 */
export async function removePasskeyOf(
  db: Db,
  userId: unknown,
  passkeyId: unknown,
  actor: string,
): Promise<void> {
  assertUuid(userId);
  const user = await findUserById(db, userId);
  if (!user) throw userNotFound();
  await deletePasskey(db, user, passkeyId, actor);
  await revokeLoginsOfUser(db, userId);
}

/**
 * Setzt das Passwort neu und widerruft alle bestehenden Sessions des Nutzers,
 * damit ein zurückgesetztes Passwort auch offene Anmeldungen beendet. Die
 * Passkeys des Kontos werden gelöscht: Wer das Konto übernommen und ein
 * eigenes Gerät hinterlegt hat, ist danach ausgesperrt.
 */
export async function resetPassword(
  db: Db,
  id: string,
  newPassword: string,
  actor: string,
): Promise<void> {
  await setPassword(db, id, newPassword, {
    kind: "nutzer-passwort-zurückgesetzt",
    actor,
    removePasskeys: true,
    changeRequired: true,
    text: (username) => `Passwort von „${username}“ zurückgesetzt`,
  });
}

async function setPassword(
  db: Db,
  id: string,
  newPassword: string,
  log: {
    kind: "nutzer-passwort-zurückgesetzt" | "nutzer-passwort-geändert";
    actor: string;
    /** Bei der Rücksetzung durch einen Admin, nicht beim eigenen Wechsel. */
    removePasskeys?: boolean;
    /** Ob der Nutzer das Passwort bei der nächsten Anmeldung ersetzen muss. */
    changeRequired?: boolean;
    text: (username: string) => string;
  },
): Promise<void> {
  assertUuid(id);
  assertPasswordText(newPassword);
  const user = await findUserById(db, id);
  if (!user) throw userNotFound();
  assertPasswordPolicy(newPassword, user.username);
  const passwordHash = await hashPassword(newPassword);
  await db.transaction(async (tx) => {
    await updateUserPasswordHash(
      tx,
      id,
      passwordHash,
      log.changeRequired ?? false,
    );
    await revokeLoginsOfUser(tx, id);
    const removed = log.removePasskeys ? await removeAllPasskeys(tx, id) : 0;
    await appendSystemLogEntry(tx, {
      kind: log.kind,
      actor: log.actor,
      text: log.text(user.username) + passkeysRemovedNote(removed),
    });
  });
}

/**
 * Selbst-Passwortänderung: prüft zunächst das aktuelle Passwort, gezählt gegen
 * dasselbe Login-Limit wie die Anmeldung, bevor es wie {@link resetPassword}
 * das neue setzt und alle Sessions widerruft.
 */
export async function changePassword(
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  id: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = await confirmCurrentPassword(
    db,
    limiter,
    ip,
    id,
    currentPassword,
  );
  await setPassword(db, id, newPassword, {
    kind: "nutzer-passwort-geändert",
    actor: user.username,
    text: (username) => `Passwort von „${username}“ selbst geändert`,
  });
}

/**
 * Ersetzt ein Start-Passwort (vom Admin vergeben) durch das eigene des
 * Nutzers, bei der Anmeldung nach dem richtigen Start-Passwort. Das neue muss
 * sich davon unterscheiden; ist das Passwort schon das eigene, weist sie ab.
 */
export async function replaceStartPassword(
  db: Db,
  id: string,
  newPassword: string,
): Promise<void> {
  assertUuid(id);
  assertPasswordText(newPassword);
  const user = await findUserById(db, id);
  if (!user) throw userNotFound();
  if (!user.passwordChangeRequired) {
    throw new ValidationError("Das Passwort wurde schon geändert.");
  }
  if (await verifyPassword(newPassword, user.passwordHash)) {
    throw new ValidationError(
      "Das neue Passwort muss sich vom Start-Passwort unterscheiden.",
    );
  }
  await setPassword(db, id, newPassword, {
    kind: "nutzer-passwort-geändert",
    actor: user.username,
    text: (username) =>
      `Start-Passwort von „${username}“ durch ein eigenes ersetzt`,
  });
}

/**
 * Prüft das aktuelle Passwort des eigenen Kontos vor einer Änderung daran,
 * gezählt gegen dasselbe Login-Limit wie die Anmeldung und, wie dort, gegen
 * die Kontosperre: Wer eine fremde Sitzung hat, kann das Passwort so nicht
 * öfter raten als an der Anmeldung. Wirft mit einer Meldung für den Nutzer,
 * wenn es nicht stimmt; sonst liefert es das Konto.
 */
export async function confirmCurrentPassword(
  db: Db,
  limiter: LoginRateLimiter,
  ip: string,
  id: string,
  currentPassword: string,
): Promise<User> {
  const user = await findUserById(db, id);
  if (!user) throw new ValidationError(WRONG_CURRENT_PASSWORD);
  let reservation: FailureReservation | null = null;
  const attempt = await limiter.attempt(ip, user.username, async () => {
    reservation = await reserveFailure(db, user.username);
    return reservation
      ? verifyPassword(currentPassword, user.passwordHash)
      : false;
  });
  if (attempt.status === "rate-limited" || !reservation) {
    throw new ValidationError(RATE_LIMITED_MESSAGE);
  }
  if (attempt.result) {
    await releaseFailure(db, reservation);
    return user;
  }
  const { lockedNow } = await confirmFailure(db, reservation);
  await appendSystemLogEntry(db, {
    kind: "anmeldung-fehlgeschlagen",
    actor: user.username,
    text: `Bestätigung des Passworts von „${user.username}“ fehlgeschlagen`,
    ip: truncatedIp(ip),
  });
  if (lockedNow) {
    await appendSystemLogEntry(db, {
      kind: "anmeldung-gesperrt",
      actor: user.username,
      text: `Passwort-Anmeldung von „${user.username}“ nach ${LOCK_AFTER_FAILURES} Fehlversuchen für ${LOCK_DURATION_MS / 60_000} Minuten gesperrt`,
      ip: truncatedIp(ip),
    });
  }
  throw new ValidationError(WRONG_CURRENT_PASSWORD);
}

export const WRONG_CURRENT_PASSWORD =
  "Das aktuelle Passwort ist nicht korrekt.";

/**
 * Deaktiviert oder reaktiviert ein Konto. Deaktivieren beendet alle Sitzungen;
 * das eigene Konto und der letzte aktive Admin bleiben aktiv. Löschen lässt
 * sich ein Konto erst deaktiviert ({@link deleteAccount}).
 */
export async function setAccountActive(
  db: Db,
  id: string,
  active: boolean,
  actor: { id: string; username: string },
): Promise<void> {
  assertUuid(id);
  if (typeof active !== "boolean") {
    throw new ValidationError("„Aktiv“ muss ja oder nein sein.");
  }
  if (!active && id === actor.id) {
    throw new ValidationError(
      "Das eigene Konto lässt sich nicht deaktivieren.",
    );
  }
  await db.transaction(async (tx) => {
    const user = await lockUser(tx, id);
    if (!user) throw userNotFound();
    if (!active) await guardLastAdmin(tx, id, "deaktiviert");
    if (!(await setUserActive(tx, id, active))) return;
    if (!active) {
      await revokeLoginsOfUser(tx, id);
      await endAssignmentsOf(tx, id, actor.username, "Konto deaktiviert");
    }
    await appendSystemLogEntry(tx, {
      kind: active ? "nutzer-reaktiviert" : "nutzer-deaktiviert",
      actor: actor.username,
      text: `Nutzer „${user.username}“ ${active ? "reaktiviert" : "deaktiviert"}`,
    });
  });
}

/**
 * Löscht ein deaktiviertes Konto (Art. 17 DSGVO): Passwort, Passkeys, TOTP
 * und Wiederherstellungscodes, Sitzungen, bekannte Geräte, offene Abfragen,
 * Einrichtungslinks, Zuweisungen und die Fehlversuche unter seinem Namen.
 * Der Nutzername bleibt als Urheber im ETB und in den Protokollen stehen und
 * ist danach für neue Konten gesperrt, damit er dort eindeutig bleibt. Das
 * eigene Konto löscht ein Admin nicht.
 */
export async function deleteAccount(
  db: Db,
  id: string,
  actor: { id: string; username: string },
): Promise<void> {
  assertUuid(id);
  if (id === actor.id) {
    throw new ValidationError("Das eigene Konto lässt sich nicht löschen.");
  }
  await db.transaction(async (tx) => {
    const user = await lockUser(tx, id);
    if (!user) throw userNotFound();
    if (user.active) {
      throw new ValidationError(
        "Nur ein deaktiviertes Konto lässt sich löschen.",
      );
    }
    await tx.query(
      "INSERT INTO deleted_usernames (username, deleted_by) VALUES ($1, $2)",
      [user.username, actor.username],
    );
    await endAssignmentsOf(tx, id, actor.username, "Konto gelöscht");
    for (const table of [
      "recovery_codes",
      "login_challenges",
      "webauthn_challenges",
      "passkeys",
      "passkey_setup_links",
      "known_devices",
      "sessions",
    ]) {
      await tx.query(`DELETE FROM ${table} WHERE user_id = $1`, [id]);
    }
    for (const table of ["login_failures", "login_locks"]) {
      await tx.query(`DELETE FROM ${table} WHERE username_lower = $1`, [
        user.username.toLowerCase(),
      ]);
    }
    await tx.query("DELETE FROM users WHERE id = $1", [id]);
    await appendSystemLogEntry(tx, {
      kind: "nutzer-gelöscht",
      actor: actor.username,
      text: `Nutzer „${user.username}“ gelöscht; der Name bleibt in ETB und Protokollen und ist für neue Konten gesperrt`,
    });
  });
}

/**
 * Liest den Nutzer und sperrt seine Zeile bis zum Ende der Transaktion, damit
 * gleichzeitige Rollenwechsel, Deaktivierungen und Zuweisungen nacheinander
 * entscheiden.
 */
async function lockUser(tx: Queryable, id: string): Promise<User | null> {
  await tx.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [id]);
  return findUserById(tx, id);
}

/** Wirft, wenn die Aktion den letzten verbleibenden Admin treffen würde. */
async function guardLastAdmin(
  tx: Queryable,
  id: string,
  verb: string,
): Promise<void> {
  const target = await findUserById(tx, id);
  if (target?.role !== "admin" || !target.active) return;
  // Admin-Zeilen sperren, damit parallele Aktionen nicht beide „letzter Admin" verpassen.
  await tx.query("SELECT id FROM users WHERE role = 'admin' FOR UPDATE");
  if ((await countAdmins(tx)) <= 1) {
    throw new ValidationError(
      `Der letzte verbleibende Admin kann nicht ${verb} werden.`,
    );
  }
}

function assertPasswordText(password: unknown): asserts password is string {
  if (typeof password !== "string") {
    throw new ValidationError("Das Passwort muss Text sein.");
  }
}

/** Eine Rolle, die sich vergeben lässt. */
function assertRole(role: unknown): asserts role is Role {
  if (!isRole(role)) throw new ValidationError("Unbekannte Rolle.");
}
