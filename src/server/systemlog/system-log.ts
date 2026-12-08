import { randomUUID } from "node:crypto";
import type { Queryable } from "@/server/db/db";

/** Welches technische Ereignis ohne Einsatzbezug ein Eintrag festhält. */
export type SystemLogKind =
  | "fahrzeug-angelegt"
  | "fahrzeug-geändert"
  | "fahrzeug-deaktiviert"
  | "fahrzeug-reaktiviert"
  | "fahrzeugart-angelegt"
  | "fahrzeugart-geändert"
  | "fahrzeugart-deaktiviert"
  | "fahrzeugart-reaktiviert"
  | "gliederung-angelegt"
  | "gliederung-geändert"
  | "gliederung-deaktiviert"
  | "gliederung-reaktiviert"
  | "anmeldung-erfolgreich"
  | "anmeldung-fehlgeschlagen"
  | "anmeldung-gesperrt"
  | "nutzer-angelegt"
  | "nutzer-rolle-geändert"
  | "nutzer-passwort-zurückgesetzt"
  | "nutzer-passwort-geändert"
  | "nutzer-deaktiviert"
  | "nutzer-reaktiviert"
  | "nutzer-gelöscht"
  | "nutzer-entsperrt"
  | "nutzer-passkey-hinzugefügt"
  | "nutzer-passkey-entfernt"
  | "nutzer-einrichtungslink-erzeugt"
  | "nutzer-einrichtungslink-widerrufen"
  | "2fa-eingerichtet"
  | "2fa-abgeschaltet"
  | "2fa-zurückgesetzt"
  | "wiederherstellungscodes-erzeugt"
  | "wiederherstellungscode-genutzt"
  | "einstellung-geändert"
  | "patientenauskunft"
  | "aktualisierung-angefordert"
  | "übung-gekennzeichnet"
  | "übung-gelöscht"
  | "dashboard-angelegt"
  | "dashboard-geändert"
  | "dashboard-gelöscht"
  | "helfer-angelegt"
  | "helfer-geändert"
  | "helfer-eingeladen"
  | "helfer-einladung-eingelöst"
  | "passwort-link-verschickt"
  | "nutzer-email-geändert";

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

/** Wonach sich das Systemprotokoll filtern lässt. */
export const SYSTEM_LOG_CATEGORIES = {
  alle: { label: "Alle", prefixes: [""] },
  anmeldungen: { label: "Anmeldungen", prefixes: ["anmeldung-"] },
  nutzerkonten: { label: "Nutzerkonten", prefixes: ["nutzer-"] },
  stammdaten: { label: "Stammdaten", prefixes: ["fahrzeug-", "gliederung-"] },
} as const;

export type SystemLogCategory = keyof typeof SYSTEM_LOG_CATEGORIES;

export const isSystemLogCategory = (
  value: unknown,
): value is SystemLogCategory =>
  typeof value === "string" && Object.hasOwn(SYSTEM_LOG_CATEGORIES, value);

export const SYSTEM_LOG_PAGE_SIZE = 100;

/**
 * Eine Seite des Systemprotokolls, jüngste Einträge zuerst: die Einträge der
 * Art `category`, älter als der Eintrag `beforeId` (ohne: ab dem jüngsten),
 * und ob es noch ältere gibt.
 */
export async function listSystemLogPage(
  db: Queryable,
  options: {
    category: SystemLogCategory;
    beforeId?: string | null;
    limit?: number;
  },
): Promise<{ entries: SystemLogEntry[]; hasMore: boolean }> {
  const { category, beforeId = null, limit = SYSTEM_LOG_PAGE_SIZE } = options;
  const patterns = SYSTEM_LOG_CATEGORIES[category].prefixes.map((p) => `${p}%`);
  const { rows } = await db.query<SystemLogRow>(
    `SELECT ${COLUMNS} FROM system_log
      WHERE kind LIKE ANY($1::text[])
        AND ($2::uuid IS NULL OR (occurred_at, id) <
              (SELECT occurred_at, id FROM system_log WHERE id = $2::uuid))
      ORDER BY occurred_at DESC, id DESC
      LIMIT $3`,
    [patterns, beforeId, limit + 1],
  );
  return {
    entries: rows.slice(0, limit).map(toEntry),
    hasMore: rows.length > limit,
  };
}

/**
 * Löscht die Anmeldeeinträge, die älter sind als die Aufbewahrungsfrist
 * (`system_log_login_retention()` in der Datenbank, 90 Tage); liefert, wie
 * viele es waren. Alle anderen Einträge lässt die Datenbank nicht löschen.
 */
export async function pruneLoginEntries(db: Queryable): Promise<number> {
  const { rows } = await db.query(
    `DELETE FROM system_log
      WHERE kind LIKE 'anmeldung-%'
        AND occurred_at < now() - system_log_login_retention()
      RETURNING id`,
  );
  return rows.length;
}
