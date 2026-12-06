import { randomUUID } from "node:crypto";
import {
  type DashboardLayout,
  INVALID_LAYOUT,
  parseLayout,
  STANDARD_LAYOUT,
} from "@/dashboard/layout";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { trimmedText, ValidationError } from "@/server/validation";

/**
 * Ein Dashboard (Spezifikation 23): eine benannte Zusammenstellung von
 * Bausteinen, für jeden Rahmeneinsatz verwendbar. Admin und Führung legen an
 * und ändern; welches ein Bildschirm zeigt, merkt sich das Gerät.
 */
export interface Dashboard {
  id: string;
  name: string;
  layout: DashboardLayout;
  /** „Standard“: lässt sich nicht löschen, zeigt jedes Gerät ohne eigene Wahl. */
  standard: boolean;
  updatedAt: Date;
  updatedBy: string;
}

interface Row {
  id: string;
  name: string;
  layout: unknown;
  is_standard: boolean;
  updated_at: Date | string;
  updated_by: string;
}

const COLUMNS = "id, name, layout, is_standard, updated_at, updated_by";

/** Ein gespeicherter Aufbau, den eine spätere Fassung nicht mehr kennt, wird leer statt kaputt. */
function readLayout(value: unknown): DashboardLayout {
  try {
    return parseLayout(value);
  } catch {
    return { widgets: [] };
  }
}

const toDashboard = (row: Row): Dashboard => ({
  id: row.id,
  name: row.name,
  layout: readLayout(row.layout),
  standard: row.is_standard,
  updatedAt: new Date(row.updated_at),
  updatedBy: row.updated_by,
});

export const DASHBOARD_NOT_FOUND = "Dashboard nicht gefunden.";
const DUPLICATE_NAME = "Ein Dashboard mit diesem Namen gibt es schon.";

function requireName(value: unknown): string {
  const name = trimmedText(value, "Der Name", 60);
  if (!name) throw new ValidationError("Der Name darf nicht leer sein.");
  return name;
}

function requireLayout(value: unknown): DashboardLayout {
  try {
    return parseLayout(value);
  } catch {
    throw new ValidationError(INVALID_LAYOUT);
  }
}

async function rejectingDuplicateName<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError(DUPLICATE_NAME);
    throw error;
  }
}

/** Alle Dashboards, „Standard“ zuerst, dann nach Name. */
export async function listDashboards(db: Queryable): Promise<Dashboard[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM dashboards
      ORDER BY is_standard DESC, lower(name), id`,
  );
  return rows.map(toDashboard);
}

export async function getDashboard(
  db: Queryable,
  id: string,
): Promise<Dashboard | null> {
  if (!isUuid(id)) return null;
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM dashboards WHERE id = $1`,
    [id],
  );
  return rows[0] ? toDashboard(rows[0]) : null;
}

/**
 * Legt ein Dashboard an: als Kopie von `copyOf` oder, ohne, mit dem Aufbau
 * von „Standard“ der App. Steht im Systemprotokoll.
 */
export async function createDashboard(
  db: Db,
  input: { name: string; copyOf?: string | null; actor: string },
): Promise<Dashboard> {
  const name = requireName(input.name);
  return db.transaction(async (tx) => {
    let layout: DashboardLayout = STANDARD_LAYOUT;
    if (input.copyOf !== undefined && input.copyOf !== null) {
      const source = await getDashboard(tx, input.copyOf);
      if (!source) throw new ValidationError(DASHBOARD_NOT_FOUND);
      layout = source.layout;
    }
    const { rows } = await rejectingDuplicateName(() =>
      tx.query<Row>(
        `INSERT INTO dashboards (id, name, layout, updated_by)
         VALUES ($1, $2, $3, $4)
         RETURNING ${COLUMNS}`,
        [randomUUID(), name, JSON.stringify(layout), input.actor],
      ),
    );
    await appendSystemLogEntry(tx, {
      kind: "dashboard-angelegt",
      actor: input.actor,
      text: `Dashboard „${name}“ angelegt`,
    });
    return toDashboard(rows[0]);
  });
}

async function lockDashboard(tx: Queryable, id: string): Promise<Dashboard> {
  if (!isUuid(id)) throw new ValidationError(DASHBOARD_NOT_FOUND);
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM dashboards WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw new ValidationError(DASHBOARD_NOT_FOUND);
  return toDashboard(rows[0]);
}

/**
 * Speichert Name und Aufbau eines Dashboards. Der Aufbau wird geprüft und
 * bereinigt gespeichert; im Systemprotokoll steht nur, dass sich etwas
 * geändert hat, nicht was.
 */
export async function saveDashboard(
  db: Db,
  input: { id: string; name: string; layout: unknown; actor: string },
): Promise<Dashboard> {
  const name = requireName(input.name);
  const layout = requireLayout(input.layout);
  return db.transaction(async (tx) => {
    const before = await lockDashboard(tx, input.id);
    const { rows } = await rejectingDuplicateName(() =>
      tx.query<Row>(
        `UPDATE dashboards
            SET name = $2, layout = $3, updated_at = now(), updated_by = $4
          WHERE id = $1
          RETURNING ${COLUMNS}`,
        [input.id, name, JSON.stringify(layout), input.actor],
      ),
    );
    await appendSystemLogEntry(tx, {
      kind: "dashboard-geändert",
      actor: input.actor,
      text:
        before.name === name
          ? `Dashboard „${name}“ geändert`
          : `Dashboard „${before.name}“ geändert, jetzt „${name}“`,
    });
    return toDashboard(rows[0]);
  });
}

/** Löscht ein Dashboard; „Standard“ bleibt. Geräte, die es zeigten, fallen auf „Standard“ zurück. */
export async function deleteDashboard(
  db: Db,
  input: { id: string; actor: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const dashboard = await lockDashboard(tx, input.id);
    if (dashboard.standard) {
      throw new ValidationError(
        "Das Dashboard „Standard“ lässt sich nicht löschen.",
      );
    }
    await tx.query("DELETE FROM dashboards WHERE id = $1", [input.id]);
    await appendSystemLogEntry(tx, {
      kind: "dashboard-gelöscht",
      actor: input.actor,
      text: `Dashboard „${dashboard.name}“ gelöscht`,
    });
  });
}
