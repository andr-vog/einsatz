import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";

/** Welches technische Ereignis ohne Einsatzbezug ein Eintrag festhält. */
export type SystemLogKind =
  | "fahrzeug-angelegt"
  | "fahrzeug-geändert"
  | "fahrzeug-deaktiviert"
  | "fahrzeug-reaktiviert"
  | "gliederung-angelegt"
  | "gliederung-geändert"
  | "gliederung-deaktiviert"
  | "gliederung-reaktiviert"
  | "anmeldung-erfolgreich"
  | "anmeldung-fehlgeschlagen"
  | "nutzer-angelegt"
  | "nutzer-rolle-geändert"
  | "nutzer-passwort-zurückgesetzt"
  | "nutzer-passwort-geändert"
  | "nutzer-deaktiviert"
  | "nutzer-reaktiviert";

export interface SystemLogEntry {
  id: string;
  occurredAt: Date;
  kind: SystemLogKind;
  /** Nutzername als Momentaufnahme wie beim Urheber eines ETB-Eintrags. */
  actor: string | null;
  text: string;
  /** Bei Anmeldungen die gekürzte IP-Adresse, sonst `null`. */
  ip: string | null;
}

interface SystemLogRow {
  id: string;
  occurred_at: string | Date;
  kind: SystemLogKind;
  actor: string | null;
  text: string;
  ip: string | null;
}

const toEntry = (row: SystemLogRow): SystemLogEntry => ({
  id: row.id,
  occurredAt: new Date(row.occurred_at),
  kind: row.kind,
  actor: row.actor,
  text: row.text,
  ip: row.ip,
});

const COLUMNS = "id, occurred_at, kind, actor, text, ip";

/** Hängt einen Eintrag an; ändern oder löschen lässt er sich danach nicht mehr. */
export async function appendSystemLogEntry(
  db: Queryable,
  input: {
    kind: SystemLogKind;
    actor: string | null;
    text: string;
    ip?: string | null;
  },
): Promise<SystemLogEntry> {
  const { rows } = await db.query<SystemLogRow>(
    `INSERT INTO system_log (id, kind, actor, text, ip)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [randomUUID(), input.kind, input.actor, input.text, input.ip ?? null],
  );
  return toEntry(rows[0]);
}

/** Die jüngsten Einträge zuerst. */
export async function listSystemLogEntries(
  db: Queryable,
  limit = 200,
): Promise<SystemLogEntry[]> {
  const { rows } = await db.query<SystemLogRow>(
    `SELECT ${COLUMNS} FROM system_log ORDER BY occurred_at DESC, id DESC LIMIT $1`,
    [limit],
  );
  return rows.map(toEntry);
}
