import { randomUUID } from "node:crypto";
import { hashPassword } from "@/server/auth/password";
import { insertSession } from "@/server/auth/sessions";
import { insertUser, type Role } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { assign } from "@/server/helfer/assignments";

/**
 * Wer sich in einem Test anmeldet: eine Rolle, oder `"fuehrungsassistenz"`,
 * ein Helfer, der in die Führung eines anderen, eigens angelegten
 * Rahmeneinsatzes eingeteilt ist. Er kommt in die volle Anwendung, hat aber
 * in keinem Rahmeneinsatz eines Tests Rechte, bis ihn {@link assignAsAssistant}
 * dort einteilt.
 */
export type Caller = Role | "fuehrungsassistenz";

/** Legt einen Nutzer mit gültiger Sitzung an und liefert deren Token. */
export async function signIn(
  db: Db,
  caller: Caller = "fuehrung",
): Promise<string> {
  return signInAs(db, `u-${randomUUID().slice(0, 8)}`, caller);
}

/** Wie {@link signIn}, mit dem Nutzernamen `username`. */
export async function signInAs(
  db: Db,
  username: string,
  caller: Caller = "fuehrung",
  options: { secondFactor?: boolean } = {},
): Promise<string> {
  const passwordHash = await hashPassword("a-very-good-password");
  const user =
    caller === "helfer" || caller === "fuehrungsassistenz"
      ? await insertHelferUser(db, username, passwordHash)
      : await insertUser(db, { username, passwordHash, role: caller });
  lastUserId = user.id;
  if (caller === "fuehrungsassistenz") {
    const elsewhere = await insertFrameOperation(db, {
      name: `Anderswo ${username}`,
      description: null,
    });
    await assignAsAssistant(db, elsewhere.id, user.id);
  }
  const token = randomUUID();
  await insertSession(db, {
    token,
    userId: user.id,
    expiresAt: new Date(Date.now() + 3_600_000),
    secondFactor: options.secondFactor,
  });
  return token;
}

/** Wie {@link signIn}, mit einer Sitzung, die mit zweitem Faktor entstand. */
export async function signInWithSecondFactor(
  db: Db,
  caller: Caller = "fuehrung",
): Promise<string> {
  return signInAs(db, `u-${randomUUID().slice(0, 8)}`, caller, {
    secondFactor: true,
  });
}

/**
 * Teilt einen Helfer in die Führung des Rahmeneinsatzes ein, als
 * Führungsassistenz. Eine Einteilung in einem anderen Rahmeneinsatz endet
 * vorher: Eine Person ist nur in einem offenen Rahmeneinsatz eingeteilt.
 */
export async function assignAsAssistant(
  db: Db,
  frameOperationId: string,
  userId: string,
): Promise<void> {
  await db.query(
    `UPDATE assignments SET ended_at = clock_timestamp(), ended_by = 'lead'
      WHERE user_id = $1 AND frame_operation_id <> $2 AND ended_at IS NULL`,
    [userId, frameOperationId],
  );
  await assign(
    db,
    frameOperationId,
    {
      userId,
      target: { place: "fuehrung" },
      function: "fuehrungsassistenz",
    },
    "lead",
  );
}

let lastUserId: string | null = null;

/** Die ID des zuletzt mit {@link signIn} oder {@link signInAs} angelegten Nutzers. */
export function lastSignedIn(): string {
  if (!lastUserId) throw new Error("Noch niemand angemeldet.");
  return lastUserId;
}

/** Ein Helfer braucht Vor-, Nachname und Gliederung (Migration 085). */
export async function insertHelferUser(
  db: Db,
  username: string,
  passwordHash: string,
): Promise<{ id: string }> {
  const unitId = randomUUID();
  await db.query(
    `INSERT INTO organizational_units (id, name, kind) VALUES ($1, $2, 'ortsverein')`,
    [unitId, `OV ${unitId}`],
  );
  const id = randomUUID();
  await db.query(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, organizational_unit_id)
     VALUES ($1, $2, $3, 'helfer', 'Hanna', 'Helfer', $4)`,
    [id, username, passwordHash, unitId],
  );
  return { id };
}
