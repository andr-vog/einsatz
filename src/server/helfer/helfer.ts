import { randomBytes, randomUUID } from "node:crypto";
import { endAssignmentsOf } from "@/server/auth/frame-operation-members";
import { hashPassword } from "@/server/auth/password";
import { revokeLoginsOfUser } from "@/server/auth/sessions";
import type { Db, Queryable } from "@/server/db/db";
import { isMailAddress } from "@/server/mail/smtp-config";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import {
  assertObject,
  assertUuid,
  trimmedText,
  ValidationError,
} from "@/server/validation";
import { assign } from "./assignments";
import { helferDisplayName, helferUsername } from "./helfer-names";

/** Ein Helfer, wie die Seite „Helfer“ ihn zeigt (Spezifikation 24). */
export interface Helfer {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  /** „Stefan Koch (GRO)“. */
  displayName: string;
  organizationalUnitId: string;
  organizationalUnit: string;
  email: string | null;
  active: boolean;
  /** Ob der Helfer sich anmelden kann; vorab angelegte haben noch keinen Zugang. */
  hasAccess: boolean;
  /** Bis wann eine offene Einladung gilt, sonst null. */
  invitationUntil: Date | null;
}

export interface HelferInput {
  firstName: string;
  lastName: string;
  organizationalUnitId: string;
  email?: string | null;
}

const MAX_NAME = 100;

interface Row {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
  organizational_unit_id: string;
  unit_name: string;
  abbreviation: string | null;
  email: string | null;
  active: boolean;
  has_access: boolean;
  invitation_until: Date | null;
}

const SELECT = `
  SELECT u.id, u.username, u.first_name, u.last_name, u.organizational_unit_id,
         o.name AS unit_name, o.abbreviation, u.email,
         u.deactivated_at IS NULL AS active,
         u.access_since IS NOT NULL AS has_access,
         (SELECT max(i.expires_at) FROM invitations i
           WHERE i.user_id = u.id AND i.used_at IS NULL AND i.expires_at > now())
           AS invitation_until
    FROM users u JOIN organizational_units o ON o.id = u.organizational_unit_id
   WHERE u.role = 'helfer'`;

const toHelfer = (row: Row): Helfer => ({
  id: row.id,
  username: row.username,
  firstName: row.first_name,
  lastName: row.last_name,
  displayName: helferDisplayName({
    firstName: row.first_name,
    lastName: row.last_name,
    abbreviation: row.abbreviation,
  }),
  organizationalUnitId: row.organizational_unit_id,
  organizationalUnit: row.unit_name,
  email: row.email,
  active: row.active,
  hasAccess: row.has_access,
  invitationUntil: row.invitation_until ? new Date(row.invitation_until) : null,
});

/** Alle Helfer, auch deaktivierte, nach Nachname und Vorname. */
export async function listHelfer(db: Queryable): Promise<Helfer[]> {
  const { rows } = await db.query<Row>(
    `${SELECT} ORDER BY lower(u.last_name), lower(u.first_name), u.username`,
  );
  return rows.map(toHelfer);
}

export async function findHelfer(
  db: Queryable,
  id: string,
): Promise<Helfer | null> {
  const { rows } = await db.query<Row>(`${SELECT} AND u.id = $1`, [id]);
  return rows[0] ? toHelfer(rows[0]) : null;
}

/** Prüft und trimmt, was die Seite „Helfer“ schickt. */
export function requireHelferInput(raw: unknown): Required<HelferInput> {
  assertObject(raw, "Ungültige Angaben zum Helfer.");
  const firstName = trimmedText(raw.firstName, "Der Vorname", MAX_NAME);
  const lastName = trimmedText(raw.lastName, "Der Nachname", MAX_NAME);
  if (!firstName || !lastName) {
    throw new ValidationError("Vorname und Nachname sind Pflicht.");
  }
  assertUuid(raw.organizationalUnitId);
  let email: string | null = null;
  if (raw.email !== undefined && raw.email !== null && raw.email !== "") {
    if (typeof raw.email !== "string") {
      throw new ValidationError("Ungültige E-Mail-Adresse.");
    }
    email = raw.email.trim() || null;
    if (email && !isMailAddress(email)) {
      throw new ValidationError(`„${email}“ ist keine E-Mail-Adresse.`);
    }
  }
  return {
    firstName,
    lastName,
    organizationalUnitId: raw.organizationalUnitId,
    email,
  };
}

/** Die aktive Gliederung mit Kürzel, sonst ein verständlicher Fehler. */
export async function unitForHelfer(
  db: Queryable,
  id: string,
): Promise<{ name: string; abbreviation: string }> {
  const { rows } = await db.query<{
    name: string;
    abbreviation: string | null;
    active: boolean;
  }>(
    "SELECT name, abbreviation, active FROM organizational_units WHERE id = $1",
    [id],
  );
  const unit = rows[0];
  if (!unit?.active) throw new ValidationError("Gliederung nicht gefunden.");
  if (!unit.abbreviation) {
    throw new ValidationError(
      `„${unit.name}“ hat noch kein Kürzel. Bitte zuerst in den Stammdaten eines eintragen.`,
    );
  }
  return { name: unit.name, abbreviation: unit.abbreviation };
}

/**
 * Der Helfer derselben Gliederung mit demselben Namen (ohne Rücksicht auf
 * Groß- und Kleinschreibung), sonst null.
 */
export async function sameHelfer(
  db: Queryable,
  input: { firstName: string; lastName: string; organizationalUnitId: string },
): Promise<{ id: string; hasAccess: boolean; active: boolean } | null> {
  const { rows } = await db.query<{
    id: string;
    has_access: boolean;
    active: boolean;
  }>(
    `SELECT id, access_since IS NOT NULL AS has_access,
            deactivated_at IS NULL AS active
       FROM users
      WHERE role = 'helfer' AND organizational_unit_id = $1
        AND lower(first_name) = lower($2) AND lower(last_name) = lower($3)`,
    [input.organizationalUnitId, input.firstName, input.lastName],
  );
  const row = rows[0];
  return row
    ? { id: row.id, hasAccess: row.has_access, active: row.active }
    : null;
}

/**
 * Ein freier Nutzername nach Schema; ist er (auch als gelöschter) vergeben,
 * hängt eine Ziffer an: „STMMaxMuster2“.
 */
async function freeUsername(db: Queryable, base: string): Promise<string> {
  const { rows } = await db.query<{ name: string }>(
    `SELECT username AS name FROM users WHERE lower(username) LIKE lower($1) || '%'
     UNION SELECT username FROM deleted_usernames WHERE lower(username) LIKE lower($1) || '%'`,
    [base],
  );
  const taken = new Set(rows.map((r) => r.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base}${n}`.toLowerCase())) return `${base}${n}`;
  }
}

/**
 * Legt einen Helfer an, ohne oder (bei der Registrierung) mit Zugang. Ohne
 * Zugang trägt er ein Passwort, das niemand kennt; anmelden kann er sich erst
 * nach Einladung oder Zuordnung. Gibt es ihn in der Gliederung schon, wird
 * nichts angelegt.
 */
export async function insertHelfer(
  tx: Queryable,
  input: Required<HelferInput>,
  options: { actor: string | null; passwordHash?: string; logText: string },
): Promise<{ id: string; username: string }> {
  const unit = await unitForHelfer(tx, input.organizationalUnitId);
  await tx.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
  if (await sameHelfer(tx, input)) {
    throw new ValidationError(
      `${input.firstName} ${input.lastName} (${unit.abbreviation}) gibt es schon. Bei zwei Personen gleichen Namens bitte den Vornamen ergänzen, etwa „Max J.“.`,
    );
  }
  const username = await freeUsername(
    tx,
    helferUsername(unit.abbreviation, input.firstName, input.lastName),
  );
  const id = randomUUID();
  const passwordHash =
    options.passwordHash ??
    (await hashPassword(randomBytes(32).toString("base64url")));
  await tx.query(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name,
                        organizational_unit_id, email, access_since)
     VALUES ($1, $2, $3, 'helfer', $4, $5, $6, $7, $8)`,
    [
      id,
      username,
      passwordHash,
      input.firstName,
      input.lastName,
      input.organizationalUnitId,
      input.email,
      options.passwordHash ? new Date() : null,
    ],
  );
  await appendSystemLogEntry(tx, {
    kind: "helfer-angelegt",
    actor: options.actor,
    text: `Helfer „${username}“ (${input.firstName} ${input.lastName}, ${unit.name}) ${options.logText}`,
  });
  return { id, username };
}

/** Legt einen Helfer vorab an, ohne Zugang (Admin, Führung). */
export async function createHelfer(
  db: Db,
  raw: unknown,
  actor: string,
): Promise<{ id: string; username: string }> {
  const input = requireHelferInput(raw);
  return db.transaction((tx) =>
    insertHelfer(tx, input, { actor, logText: "vorab angelegt" }),
  );
}

export const MAX_IMPORT_LINES = 200;

/** Ein Name aus einer Zeile: „Nachname, Vorname“ oder „Vorname Nachname“. */
export function parseNameLine(
  line: string,
): { firstName: string; lastName: string } | null {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text) return null;
  const comma = text.indexOf(",");
  if (comma >= 0) {
    const lastName = text.slice(0, comma).trim();
    const firstName = text.slice(comma + 1).trim();
    return firstName && lastName ? { firstName, lastName } : null;
  }
  const space = text.lastIndexOf(" ");
  if (space < 0) return null;
  return { firstName: text.slice(0, space), lastName: text.slice(space + 1) };
}

/**
 * Legt aus einer eingefügten Liste (je Zeile ein Name) Helfer einer
 * Gliederung an. Wen es schon gibt, überspringt sie; unlesbare Zeilen nennt
 * sie. Alles oder nichts: Scheitert eine Zeile anders, bleibt die Liste
 * ungespeichert.
 */
export async function importHelfer(
  db: Db,
  raw: unknown,
  actor: string,
): Promise<{ created: string[]; skipped: string[]; unreadable: string[] }> {
  assertObject(raw, "Ungültige Liste.");
  if (typeof raw.text !== "string")
    throw new ValidationError("Ungültige Liste.");
  assertUuid(raw.organizationalUnitId);
  const unitId = raw.organizationalUnitId;
  const lines = raw.text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) throw new ValidationError("Die Liste ist leer.");
  if (lines.length > MAX_IMPORT_LINES) {
    throw new ValidationError(
      `Höchstens ${MAX_IMPORT_LINES} Namen auf einmal.`,
    );
  }
  return db.transaction(async (tx) => {
    await unitForHelfer(tx, unitId);
    const created: string[] = [];
    const skipped: string[] = [];
    const unreadable: string[] = [];
    for (const line of lines) {
      const name = parseNameLine(line);
      if (!name) {
        unreadable.push(line.trim());
        continue;
      }
      const input = requireHelferInput({
        ...name,
        organizationalUnitId: unitId,
      });
      if (await sameHelfer(tx, input)) {
        skipped.push(`${input.firstName} ${input.lastName}`);
        continue;
      }
      const { username } = await insertHelfer(tx, input, {
        actor,
        logText: "vorab angelegt (Liste)",
      });
      created.push(username);
    }
    return { created, skipped, unreadable };
  });
}

/**
 * Ändert Name, Gliederung und E-Mail eines Helfers. Der Nutzername bleibt
 * (Spezifikation 24): Angemeldet wird weiter mit dem alten.
 */
export async function updateHelfer(
  db: Db,
  id: unknown,
  raw: unknown,
  actor: string,
): Promise<void> {
  assertUuid(id);
  const input = requireHelferInput(raw);
  await db.transaction(async (tx) => {
    const before = await lockHelfer(tx, id);
    const unit = await unitForHelfer(tx, input.organizationalUnitId);
    const changes: string[] = [];
    if (
      before.first_name !== input.firstName ||
      before.last_name !== input.lastName
    ) {
      changes.push(`Name ${input.firstName} ${input.lastName}`);
    }
    if (before.organizational_unit_id !== input.organizationalUnitId) {
      changes.push(`Gliederung ${unit.name}`);
    }
    if (before.email !== input.email) {
      changes.push(input.email ? "E-Mail geändert" : "E-Mail entfernt");
    }
    if (changes.length === 0) return;
    const twin = await sameHelfer(tx, input);
    if (twin && twin.id !== id) {
      throw new ValidationError(
        `${input.firstName} ${input.lastName} (${unit.abbreviation}) gibt es schon.`,
      );
    }
    await tx.query(
      `UPDATE users SET first_name = $2, last_name = $3,
              organizational_unit_id = $4, email = $5
        WHERE id = $1`,
      [
        id,
        input.firstName,
        input.lastName,
        input.organizationalUnitId,
        input.email,
      ],
    );
    await appendSystemLogEntry(tx, {
      kind: "helfer-geändert",
      actor,
      text: `Helfer „${before.username}“ geändert: ${changes.join(", ")}`,
    });
  });
}

/**
 * Deaktiviert oder reaktiviert einen Helfer (Admin, Führung). Deaktivieren
 * beendet seine Sitzungen und offenen Einladungen. Andere Konten verwaltet
 * nur ein Admin in der Nutzerverwaltung.
 */
export async function setHelferActive(
  db: Db,
  id: unknown,
  active: unknown,
  actor: string,
): Promise<void> {
  assertUuid(id);
  if (typeof active !== "boolean") {
    throw new ValidationError("„Aktiv“ muss ja oder nein sein.");
  }
  await db.transaction(async (tx) => {
    const helfer = await lockHelfer(tx, id);
    if ((helfer.deactivated_at === null) === active) return;
    await tx.query(
      `UPDATE users SET deactivated_at = ${active ? "NULL" : "now()"} WHERE id = $1`,
      [id],
    );
    if (!active) await revokeLoginsOfUser(tx, id);
    await appendSystemLogEntry(tx, {
      kind: active ? "nutzer-reaktiviert" : "nutzer-deaktiviert",
      actor,
      text: `Helfer „${helfer.username}“ ${active ? "reaktiviert" : "deaktiviert"}`,
    });
  });
}

export const HELFER_NOT_FOUND = "Helfer nicht gefunden.";

export async function lockHelfer(tx: Queryable, id: string) {
  const { rows } = await tx.query<{
    username: string;
    first_name: string;
    last_name: string;
    organizational_unit_id: string;
    email: string | null;
    deactivated_at: Date | null;
    access_since: Date | null;
  }>(
    `SELECT username, first_name, last_name, organizational_unit_id, email,
            deactivated_at, access_since
       FROM users WHERE id = $1 AND role = 'helfer' FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw new ValidationError(HELFER_NOT_FOUND);
  return rows[0];
}

/** Die alten Rollen, die in Helfer aufgehen (Spezifikation 24, Rollenmodell). */
const CONVERTIBLE_ROLES = ["mitarbeit", "einsatzleiter_mobil"];

/**
 * Wandelt ein Konto mit einer alten Rolle (Mitarbeit, Einsatzleiter mobil)
 * in einen Helfer um (Spezifikation 24): Es bekommt Namen und Gliederung,
 * behält Nutzernamen, Passwort und Passkeys; seine Sitzungen enden, damit die
 * neue Rolle gleich gilt. Wo es als Mitarbeit einem laufenden oder
 * vorbereiteten Rahmeneinsatz zugewiesen war, ist es danach als
 * Führungsassistenz eingeteilt, außer es ist dort schon eingeteilt; die
 * Zuweisungen enden. Gibt zurück, in welche Rahmeneinsätze es eingeteilt
 * wurde.
 */
export async function convertToHelfer(
  db: Db,
  userId: unknown,
  raw: unknown,
  actor: string,
): Promise<{ frameOperationIds: string[] }> {
  assertUuid(userId);
  const input = requireHelferInput(raw);
  const frameOperationIds = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ username: string; role: string }>(
      "SELECT username, role FROM users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    const user = rows[0];
    if (!user) throw new ValidationError("Nutzer nicht gefunden.");
    if (!CONVERTIBLE_ROLES.includes(user.role)) {
      throw new ValidationError(
        "Nur Konten mit der Rolle Mitarbeit oder Einsatzleiter mobil lassen sich in Helfer umwandeln.",
      );
    }
    const unit = await unitForHelfer(tx, input.organizationalUnitId);
    if (await sameHelfer(tx, input)) {
      throw new ValidationError(
        `${input.firstName} ${input.lastName} (${unit.abbreviation}) gibt es schon als Helfer.`,
      );
    }
    const { rows: members } = await tx.query<{ frame_operation_id: string }>(
      `SELECT m.frame_operation_id FROM frame_operation_members m
         JOIN frame_operations f ON f.id = m.frame_operation_id
        WHERE m.user_id = $1 AND f.status <> 'closed'
          AND NOT EXISTS (SELECT 1 FROM assignments a
                           WHERE a.frame_operation_id = m.frame_operation_id
                             AND a.user_id = m.user_id AND a.ended_at IS NULL)`,
      [userId],
    );
    await endAssignmentsOf(tx, userId, actor, "in Helfer umgewandelt");
    await tx.query(
      `UPDATE users SET role = 'helfer', first_name = $2, last_name = $3,
              organizational_unit_id = $4, email = COALESCE($5, email)
        WHERE id = $1`,
      [
        userId,
        input.firstName,
        input.lastName,
        input.organizationalUnitId,
        input.email,
      ],
    );
    await revokeLoginsOfUser(tx, userId);
    await appendSystemLogEntry(tx, {
      kind: "nutzer-rolle-geändert",
      actor,
      text: `„${user.username}“ in Helfer umgewandelt (${input.firstName} ${input.lastName}, ${unit.name})`,
    });
    return members.map((m) => m.frame_operation_id);
  });
  const assigned: string[] = [];
  for (const frameOperationId of frameOperationIds) {
    try {
      await assign(
        db,
        frameOperationId,
        {
          userId,
          target: { place: "fuehrung" },
          function: "fuehrungsassistenz",
        },
        actor,
      );
      assigned.push(frameOperationId);
    } catch (error) {
      // Inzwischen abgeschlossen: Dort braucht es keine Einteilung mehr.
      if (!(error instanceof ValidationError)) throw error;
    }
  }
  return { frameOperationIds: assigned };
}
