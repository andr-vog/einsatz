import { createHash, randomBytes, randomUUID } from "node:crypto";
import { assertPasswordPolicy, hashPassword } from "@/server/auth/password";
import { openSecret, sealSecret } from "@/server/auth/secret-box";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertObject, assertUuid, ValidationError } from "@/server/validation";
import {
  insertHelfer,
  requireHelferInput,
  sameHelfer,
  unitForHelfer,
} from "./helfer";
import { helferDisplayName, helferUsername } from "./helfer-names";

/*
 * Registrierungs-QR (Spezifikation 24): Je Rahmeneinsatz zeigt die Führung
 * einen QR-Code. Wer ihn scannt, legt sich ein Konto an und ist im Dienst
 * anwesend; sehen kann er erst etwas, wenn die Führung ihn einteilt. Ergibt
 * der Name den eines vorab angelegten Helfers ohne Zugang, wartet das
 * Passwort, bis die Führung bestätigt, dass es diese Person ist.
 */

export const REGISTRATION_CODE_INVALID =
  "Dieser Registrierungs-QR gilt nicht (mehr). Bitte bei der Führung nachfragen.";

const hashCode = (code: string) =>
  createHash("sha256").update(code).digest("hex");

const secretContext = (id: string) => `registration_codes.code_secret:${id}`;

/**
 * Erzeugt den Registrierungs-QR eines offenen Rahmeneinsatzes; ein bisheriger
 * gilt danach nicht mehr. Liefert den Code.
 */
export async function createRegistrationCode(
  db: Db,
  frameOperationId: unknown,
  actor: string,
): Promise<{ code: string }> {
  assertUuid(frameOperationId);
  const code = randomBytes(16).toString("base64url");
  const id = randomUUID();
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    await revokeOpenCode(tx, frameOperationId, actor);
    await tx.query(
      `INSERT INTO registration_codes (id, frame_operation_id, code_hash, code_secret, created_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        id,
        frameOperationId,
        hashCode(code),
        sealSecret(code, secretContext(id)),
        actor,
      ],
    );
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "registrierungscode-erzeugt",
      actor,
      text: "Registrierungs-QR erzeugt",
    });
  });
  return { code };
}

async function revokeOpenCode(
  tx: Queryable,
  frameOperationId: string,
  actor: string,
): Promise<boolean> {
  const { rows } = await tx.query(
    `UPDATE registration_codes SET revoked_at = now(), revoked_by = $2
      WHERE frame_operation_id = $1 AND revoked_at IS NULL RETURNING id`,
    [frameOperationId, actor],
  );
  return rows.length > 0;
}

/** Widerruft den Registrierungs-QR eines Rahmeneinsatzes. */
export async function revokeRegistrationCode(
  db: Db,
  frameOperationId: unknown,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  await db.transaction(async (tx) => {
    if (!(await revokeOpenCode(tx, frameOperationId, actor))) {
      throw new ValidationError("Es gibt keinen gültigen Registrierungs-QR.");
    }
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "registrierungscode-widerrufen",
      actor,
      text: "Registrierungs-QR widerrufen",
    });
  });
}

/** Der gültige Code des Rahmeneinsatzes, damit die Führung ihn wieder zeigen kann. */
export async function currentRegistrationCode(
  db: Queryable,
  frameOperationId: string,
): Promise<{ code: string; createdAt: Date } | null> {
  const { rows } = await db.query<{
    id: string;
    code_secret: string;
    created_at: Date;
  }>(
    `SELECT c.id, c.code_secret, c.created_at
       FROM registration_codes c JOIN frame_operations f ON f.id = c.frame_operation_id
      WHERE c.frame_operation_id = $1 AND c.revoked_at IS NULL AND f.status <> 'closed'`,
    [frameOperationId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    code: openSecret(row.code_secret, secretContext(row.id)),
    createdAt: new Date(row.created_at),
  };
}

/** Der Rahmeneinsatz hinter einem gültigen Code, sonst null. */
export async function frameOperationOfCode(
  db: Queryable,
  code: unknown,
): Promise<{ id: string; name: string } | null> {
  if (typeof code !== "string" || code.length > 100) return null;
  const { rows } = await db.query<{ id: string; name: string }>(
    `SELECT f.id, f.name
       FROM registration_codes c JOIN frame_operations f ON f.id = c.frame_operation_id
      WHERE c.code_hash = $1 AND c.revoked_at IS NULL AND f.status <> 'closed'`,
    [hashCode(code)],
  );
  return rows[0] ?? null;
}

/** Die Gliederungen, die sich bei der Registrierung wählen lassen: aktiv, mit Kürzel. */
export async function registrationUnits(
  db: Queryable,
): Promise<{ id: string; name: string; abbreviation: string }[]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    abbreviation: string;
  }>(
    `SELECT id, name, abbreviation FROM organizational_units
      WHERE active AND abbreviation IS NOT NULL ORDER BY lower(name)`,
  );
  return rows;
}

export type RegistrationResult =
  | { kind: "neu"; userId: string; username: string }
  | { kind: "zuordnung"; username: string };

/**
 * Registriert einen Helfer über den Code. Ein neuer Name ergibt ein Konto mit
 * Zugang; der Name eines vorab angelegten Helfers ohne Zugang eine
 * Registrierung, die auf die Führung wartet. Wer schon einen Zugang hat,
 * meldet sich an.
 */
export async function registerHelfer(
  db: Db,
  code: unknown,
  raw: unknown,
): Promise<RegistrationResult> {
  const frameOperation = await frameOperationOfCode(db, code);
  if (!frameOperation) throw new ValidationError(REGISTRATION_CODE_INVALID);
  assertObject(raw, "Ungültige Angaben.");
  const input = requireHelferInput({
    firstName: raw.firstName,
    lastName: raw.lastName,
    organizationalUnitId: raw.organizationalUnitId,
  });
  if (typeof raw.password !== "string") {
    throw new ValidationError("Bitte ein Passwort eingeben.");
  }
  const unit = await unitForHelfer(db, input.organizationalUnitId);
  const username = helferUsername(
    unit.abbreviation,
    input.firstName,
    input.lastName,
  );
  assertPasswordPolicy(raw.password, username);
  const passwordHash = await hashPassword(raw.password);
  const name = `${input.firstName} ${input.lastName} (${unit.abbreviation})`;

  return db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperation.id);
    await tx.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
    const known = await sameHelfer(tx, input);
    if (known && !known.active) {
      throw new ValidationError(
        "Dieses Konto ist deaktiviert. Bitte an die Führung wenden.",
      );
    }
    if (known?.hasAccess) {
      const { rows } = await tx.query<{ username: string }>(
        "SELECT username FROM users WHERE id = $1",
        [known.id],
      );
      throw new ValidationError(
        `Dieses Konto gibt es schon. Bitte mit „${rows[0].username}“ anmelden; wer nicht diese Person ist, wendet sich an die Führung.`,
      );
    }
    if (known) {
      const { rows } = await tx.query<{ username: string }>(
        "SELECT username FROM users WHERE id = $1",
        [known.id],
      );
      const claimed = await tx.query(
        `INSERT INTO registrations (id, frame_operation_id, user_id, kind, pending_password_hash)
         VALUES ($1, $2, $3, 'zuordnung', $4)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [randomUUID(), frameOperation.id, known.id, passwordHash],
      );
      if (claimed.rows.length === 0) {
        throw new ValidationError(
          "Für diesen Namen wartet schon eine Registrierung auf die Führung.",
        );
      }
      await appendLogEntry(tx, {
        frameOperationId: frameOperation.id,
        kind: "helfer-registriert",
        actor: rows[0].username,
        text: `${name} hat sich registriert; wartet auf Bestätigung durch die Führung`,
      });
      return { kind: "zuordnung", username: rows[0].username } as const;
    }
    const created = await insertHelfer(tx, input, {
      actor: null,
      passwordHash,
      logText: `über den Registrierungs-QR von „${frameOperation.name}“ registriert`,
    });
    await tx.query(
      `INSERT INTO registrations (id, frame_operation_id, user_id, kind)
       VALUES ($1, $2, $3, 'neu')`,
      [randomUUID(), frameOperation.id, created.id],
    );
    await markPresentTx(tx, frameOperation.id, created.id);
    await appendLogEntry(tx, {
      frameOperationId: frameOperation.id,
      kind: "helfer-registriert",
      actor: created.username,
      text: `${name} hat sich registriert und ist anwesend`,
    });
    return {
      kind: "neu",
      userId: created.id,
      username: created.username,
    } as const;
  });
}

async function markPresentTx(
  tx: Queryable,
  frameOperationId: string,
  userId: string,
): Promise<boolean> {
  const { rows } = await tx.query(
    `INSERT INTO attendances (frame_operation_id, user_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING
     RETURNING user_id`,
    [frameOperationId, userId],
  );
  return rows.length > 0;
}

/**
 * „Ich bin da“: Ein angemeldeter Helfer scannt den Registrierungs-QR und ist
 * im Rahmeneinsatz anwesend. Liefert den Rahmeneinsatz.
 */
export async function markPresent(
  db: Db,
  code: unknown,
  user: { id: string; username: string; role: string },
): Promise<{ id: string; name: string }> {
  const frameOperation = await frameOperationOfCode(db, code);
  if (!frameOperation) throw new ValidationError(REGISTRATION_CODE_INVALID);
  if (user.role !== "helfer") {
    throw new ValidationError("Als anwesend melden sich nur Helfer.");
  }
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperation.id);
    const name = await displayNameOf(tx, user.id);
    if (await markPresentTx(tx, frameOperation.id, user.id)) {
      await appendLogEntry(tx, {
        frameOperationId: frameOperation.id,
        kind: "helfer-anwesend",
        actor: user.username,
        text: `${name} ist anwesend`,
      });
    }
  });
  return frameOperation;
}

async function displayNameOf(tx: Queryable, userId: string): Promise<string> {
  const { rows } = await tx.query<{
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
  }>(
    `SELECT u.username, u.first_name, u.last_name, o.abbreviation
       FROM users u LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE u.id = $1`,
    [userId],
  );
  const row = rows[0];
  return row.first_name && row.last_name
    ? helferDisplayName({
        firstName: row.first_name,
        lastName: row.last_name,
        abbreviation: row.abbreviation,
      })
    : row.username;
}

/** Was die Führung im Dialog „Registrierung und Anwesenheit“ sieht. */
export interface Attendance {
  /** Registrierungen, die auf Bestätigung warten. */
  pending: { id: string; displayName: string; username: string; at: Date }[];
  /** Wer anwesend ist, mit „neu registriert“ für neue Konten aus diesem Dienst. */
  present: {
    userId: string;
    displayName: string;
    username: string;
    since: Date;
    newlyRegistered: boolean;
  }[];
}

export async function attendanceOf(
  db: Queryable,
  frameOperationId: string,
): Promise<Attendance> {
  const name = (r: {
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
    username: string;
  }) =>
    r.first_name && r.last_name
      ? helferDisplayName({
          firstName: r.first_name,
          lastName: r.last_name,
          abbreviation: r.abbreviation,
        })
      : r.username;
  const pending = await db.query<{
    id: string;
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
    created_at: Date;
  }>(
    `SELECT r.id, u.username, u.first_name, u.last_name, o.abbreviation, r.created_at
       FROM registrations r JOIN users u ON u.id = r.user_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE r.frame_operation_id = $1 AND r.kind = 'zuordnung' AND r.resolved_at IS NULL
      ORDER BY r.created_at`,
    [frameOperationId],
  );
  const present = await db.query<{
    user_id: string;
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
    since: Date;
    newly: boolean;
  }>(
    `SELECT a.user_id, u.username, u.first_name, u.last_name, o.abbreviation, a.since,
            EXISTS (SELECT 1 FROM registrations r
                     WHERE r.frame_operation_id = a.frame_operation_id
                       AND r.user_id = a.user_id AND r.kind = 'neu') AS newly
       FROM attendances a JOIN users u ON u.id = a.user_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE a.frame_operation_id = $1
      ORDER BY lower(u.last_name), lower(u.first_name), u.username`,
    [frameOperationId],
  );
  return {
    pending: pending.rows.map((r) => ({
      id: r.id,
      displayName: name(r),
      username: r.username,
      at: new Date(r.created_at),
    })),
    present: present.rows.map((r) => ({
      userId: r.user_id,
      displayName: name(r),
      username: r.username,
      since: new Date(r.since),
      newlyRegistered: r.newly,
    })),
  };
}

/**
 * Bestätigt oder lehnt eine wartende Registrierung ab. Bestätigt bekommt der
 * vorab angelegte Helfer das gewählte Passwort und damit einen Zugang und ist
 * anwesend.
 */
export async function resolveRegistration(
  db: Db,
  frameOperationId: unknown,
  registrationId: unknown,
  confirm: unknown,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(registrationId);
  if (typeof confirm !== "boolean") {
    throw new ValidationError("Ungültige Entscheidung.");
  }
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, frameOperationId);
    const { rows } = await tx.query<{
      user_id: string;
      pending_password_hash: string;
    }>(
      `SELECT user_id, pending_password_hash FROM registrations
        WHERE id = $1 AND frame_operation_id = $2 AND kind = 'zuordnung'
          AND resolved_at IS NULL
        FOR UPDATE`,
      [registrationId, frameOperationId],
    );
    const registration = rows[0];
    if (!registration) {
      throw new ValidationError("Diese Registrierung wartet nicht mehr.");
    }
    const name = await displayNameOf(tx, registration.user_id);
    await tx.query(
      `UPDATE registrations
          SET resolved_at = now(), resolved_by = $2, outcome = $3,
              pending_password_hash = NULL
        WHERE id = $1`,
      [registrationId, actor, confirm ? "bestätigt" : "abgelehnt"],
    );
    if (confirm) {
      const { rows: updated } = await tx.query<{ username: string }>(
        `UPDATE users SET password_hash = $2, password_change_required = false,
                access_since = now()
          WHERE id = $1 AND access_since IS NULL AND deactivated_at IS NULL
          RETURNING username`,
        [registration.user_id, registration.pending_password_hash],
      );
      if (!updated[0]) {
        throw new ValidationError(
          "Der Helfer hat inzwischen einen Zugang oder ist deaktiviert.",
        );
      }
      await markPresentTx(tx, frameOperationId, registration.user_id);
      await appendSystemLogEntry(tx, {
        kind: "helfer-einladung-eingelöst",
        actor,
        text: `Registrierung von „${updated[0].username}“ bestätigt, Passwort gesetzt`,
      });
    }
    await appendLogEntry(tx, {
      frameOperationId,
      kind: confirm ? "registrierung-bestätigt" : "registrierung-abgelehnt",
      actor,
      text: confirm
        ? `Registrierung von ${name} bestätigt; anwesend`
        : `Registrierung als ${name} abgelehnt`,
    });
  });
}

/** Wo ein Helfer gerade anwesend ist: offene Rahmeneinsätze, neueste zuerst. */
export async function presenceOf(
  db: Queryable,
  userId: string,
): Promise<{ id: string; name: string; since: Date }[]> {
  const { rows } = await db.query<{ id: string; name: string; since: Date }>(
    `SELECT f.id, f.name, a.since
       FROM attendances a JOIN frame_operations f ON f.id = a.frame_operation_id
      WHERE a.user_id = $1 AND f.status <> 'closed'
      ORDER BY a.since DESC`,
    [userId],
  );
  return rows.map((r) => ({ ...r, since: new Date(r.since) }));
}
