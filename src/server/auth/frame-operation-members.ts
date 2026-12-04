import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { assertUuid, ValidationError } from "@/server/validation";

export interface Member {
  id: string;
  username: string;
}

const NOT_ASSIGNABLE =
  "Nur Nutzer mit der Rolle Mitarbeit lassen sich zuweisen.";

export async function isMember(
  db: Queryable,
  frameOperationId: string,
  userId: string,
): Promise<boolean> {
  const { rows } = await db.query(
    "SELECT 1 FROM frame_operation_members WHERE frame_operation_id = $1 AND user_id = $2",
    [frameOperationId, userId],
  );
  return rows.length > 0;
}

/** Die zugewiesenen Nutzer eines Rahmeneinsatzes, nach Name. */
export async function listMembers(
  db: Queryable,
  frameOperationId: string,
): Promise<Member[]> {
  const { rows } = await db.query<Member>(
    `SELECT u.id, u.username FROM frame_operation_members m
       JOIN users u ON u.id = m.user_id
      WHERE m.frame_operation_id = $1
      ORDER BY lower(u.username)`,
    [frameOperationId],
  );
  return rows;
}

/** Wen Führung zuweisen kann: alle aktiven Nutzer mit der Rolle Mitarbeit. */
export async function listAssignableUsers(db: Queryable): Promise<Member[]> {
  const { rows } = await db.query<Member>(
    `SELECT id, username FROM users
      WHERE role = 'mitarbeit' AND deactivated_at IS NULL
      ORDER BY lower(username)`,
  );
  return rows;
}

export async function listFrameOperationIdsOfMember(
  db: Queryable,
  userId: string,
): Promise<string[]> {
  const { rows } = await db.query<{ frame_operation_id: string }>(
    "SELECT frame_operation_id FROM frame_operation_members WHERE user_id = $1",
    [userId],
  );
  return rows.map((r) => r.frame_operation_id);
}

/**
 * Weist einen aktiven Nutzer mit der Rolle Mitarbeit einem laufenden Rahmeneinsatz
 * zu und hält das im technischen Einsatzprotokoll fest.
 */
export async function assignMember(
  db: Db,
  frameOperationId: string,
  userId: string,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  await db.transaction(async (tx) => {
    await lockRunningFrameOperation(tx, frameOperationId);
    const { rows } = await tx.query<{
      username: string;
      role: string;
      deactivated_at: Date | null;
    }>(
      // FOR SHARE: Rollenwechsel und Deaktivieren (FOR UPDATE) warten, bis
      // diese Zuweisung steht, und beenden sie dann; oder sie kommen zuerst,
      // und die Zuweisung sieht die neue Rolle.
      "SELECT username, role, deactivated_at FROM users WHERE id = $1 FOR SHARE",
      [userId],
    );
    const user = rows[0];
    if (!user) throw new ValidationError("Nutzer nicht gefunden.");
    if (user.role !== "mitarbeit" || user.deactivated_at !== null) {
      throw new ValidationError(NOT_ASSIGNABLE);
    }
    const inserted = await tx.query(
      `INSERT INTO frame_operation_members (frame_operation_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING user_id`,
      [frameOperationId, userId],
    );
    if (inserted.rows.length === 0) return;
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "mitarbeit-zugewiesen",
      actor,
      text: `Nutzer „${user.username}“ als Mitarbeit zugewiesen`,
    });
  });
}

/**
 * Entzieht die Zuweisung in einem laufenden Rahmeneinsatz und hält das im
 * technischen Einsatzprotokoll fest.
 */
export async function unassignMember(
  db: Db,
  frameOperationId: string,
  userId: string,
  actor: string,
): Promise<void> {
  assertUuid(frameOperationId);
  assertUuid(userId);
  await db.transaction(async (tx) => {
    // Auch nach dem Abschluss: Der Zugang soll enden können.
    const { rows: found } = await tx.query(
      "SELECT 1 FROM frame_operations WHERE id = $1 FOR SHARE",
      [frameOperationId],
    );
    if (!found[0]) throw new ValidationError("Rahmeneinsatz nicht gefunden.");
    const { rows } = await tx.query<{ username: string }>(
      `DELETE FROM frame_operation_members m USING users u
        WHERE m.frame_operation_id = $1 AND m.user_id = $2 AND u.id = m.user_id
        RETURNING u.username`,
      [frameOperationId, userId],
    );
    if (!rows[0]) return;
    await appendLogEntry(tx, {
      frameOperationId,
      kind: "mitarbeit-entzogen",
      actor,
      text: `Zuweisung von Nutzer „${rows[0].username}“ entzogen`,
    });
  });
}

/**
 * Beendet alle Zuweisungen eines Nutzers, auch in abgeschlossenen Rahmeneinsätzen,
 * und hält das im technischen Protokoll jedes Rahmeneinsatzes fest; `reason` sagt,
 * warum (etwa „Konto deaktiviert“). Läuft in der Transaktion des Aufrufers.
 */
export async function endAssignmentsOf(
  tx: Queryable,
  userId: string,
  actor: string,
  reason: string,
): Promise<void> {
  const { rows } = await tx.query<{
    frame_operation_id: string;
    username: string;
  }>(
    `DELETE FROM frame_operation_members m USING users u
      WHERE m.user_id = $1 AND u.id = m.user_id
      RETURNING m.frame_operation_id, u.username`,
    [userId],
  );
  for (const row of rows) {
    await appendLogEntry(tx, {
      frameOperationId: row.frame_operation_id,
      kind: "mitarbeit-entzogen",
      actor,
      text: `Zuweisung von Nutzer „${row.username}“ entzogen (${reason})`,
    });
  }
}

/** Ein laufender Rahmeneinsatz ist aktiv oder in Vorbereitung. */
async function lockRunningFrameOperation(
  tx: Queryable,
  frameOperationId: string,
) {
  const { rows } = await tx.query<{ status: string }>(
    "SELECT status FROM frame_operations WHERE id = $1 FOR SHARE",
    [frameOperationId],
  );
  if (!rows[0]) throw new ValidationError("Rahmeneinsatz nicht gefunden.");
  if (rows[0].status === "closed") {
    throw new ValidationError("Der Rahmeneinsatz ist abgeschlossen.");
  }
}
