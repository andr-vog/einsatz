import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";
import { assertUuid } from "@/server/validation";

/** Welches technische Ereignis ein Eintrag festhält. */
export type OperationLogKind =
  | "traccar-zugeordnet"
  | "traccar-gelöst"
  | "traccar-veraltet"
  | "traccar-live"
  | "mitarbeit-zugewiesen"
  | "mitarbeit-entzogen"
  | "fahrzeug-eingesetzt"
  | "fahrzeug-herausgelöst"
  | "fahrzeugstatus"
  | "sprechwunsch"
  | "sprechwunsch-quittiert"
  | "besatzung-geändert"
  | "fahrzeug-verknüpft"
  | "fahrzeug-verknüpfung-gelöst"
  // Nur noch in Einträgen aus der Zeit der Gerätelinks; neue gibt es nicht.
  | "gerätelinks-eingeschaltet"
  | "gerätelinks-ausgeschaltet";

export interface OperationLogEntry {
  id: string;
  operationId: string;
  occurredAt: Date;
  kind: OperationLogKind;
  /** Nutzername als Momentaufnahme wie beim Urheber eines ETB-Eintrags. */
  actor: string | null;
  text: string;
}

interface OperationLogRow {
  id: string;
  frame_operation_id: string;
  occurred_at: string | Date;
  kind: OperationLogKind;
  actor: string | null;
  text: string;
}

const toEntry = (row: OperationLogRow): OperationLogEntry => ({
  id: row.id,
  operationId: row.frame_operation_id,
  occurredAt: new Date(row.occurred_at),
  kind: row.kind,
  actor: row.actor,
  text: row.text,
});

const COLUMNS = "id, frame_operation_id, occurred_at, kind, actor, text";

/** Hängt einen Eintrag an; ändern oder löschen lässt er sich danach nicht mehr. */
export async function appendLogEntry(
  db: Queryable,
  input: {
    operationId: string;
    kind: OperationLogKind;
    actor: string | null;
    text: string;
  },
): Promise<OperationLogEntry> {
  assertUuid(input.operationId);
  const { rows } = await db.query<OperationLogRow>(
    `INSERT INTO frame_operation_log (id, frame_operation_id, kind, actor, text)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [randomUUID(), input.operationId, input.kind, input.actor, input.text],
  );
  return toEntry(rows[0]);
}

export async function listLogEntries(
  db: Queryable,
  operationId: string,
): Promise<OperationLogEntry[]> {
  const { rows } = await db.query<OperationLogRow>(
    `SELECT ${COLUMNS} FROM frame_operation_log WHERE frame_operation_id = $1 ORDER BY occurred_at ASC, id ASC`,
    [operationId],
  );
  return rows.map(toEntry);
}
