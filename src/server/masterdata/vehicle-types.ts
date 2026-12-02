import { randomUUID } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import {
  assertObject,
  assertUuid,
  trimmedName,
  ValidationError,
} from "@/server/validation";

/**
 * Fahrzeugarten als Stammdaten (Spezifikation 19): angelegt, umbenannt und
 * deaktiviert vom Admin, nie gelöscht. Fahrzeuge verweisen über den Namen;
 * eine Umbenennung zieht in der Datenbank mit.
 */
export interface VehicleTypeInput {
  name: string;
}

export interface VehicleTypeEntry extends VehicleTypeInput {
  id: string;
  active: boolean;
}

interface Row {
  id: string;
  name: string;
  active: boolean;
}

const COLUMNS = "id, name, active";

function requireInput(input: unknown): VehicleTypeInput {
  assertObject(input, "Ungültige Fahrzeugart.");
  const name = trimmedName(input.name, "Der Name der Fahrzeugart");
  if (!name) {
    throw new ValidationError("Der Name der Fahrzeugart darf nicht leer sein.");
  }
  return { name };
}

const lockTypes = (tx: Queryable) =>
  tx.query("LOCK TABLE vehicle_types IN SHARE ROW EXCLUSIVE MODE");

async function assertNameFree(tx: Queryable, name: string, exceptId?: string) {
  const { rows } = await tx.query(
    "SELECT id FROM vehicle_types WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2",
    [name, exceptId ?? null],
  );
  if (rows.length > 0) {
    throw new ValidationError(`Die Fahrzeugart „${name}“ gibt es schon.`);
  }
}

async function lockType(tx: Queryable, id: string): Promise<Row> {
  assertUuid(id);
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM vehicle_types WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw new ValidationError("Fahrzeugart nicht gefunden.");
  return rows[0];
}

export async function listVehicleTypes(
  db: Queryable,
): Promise<VehicleTypeEntry[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM vehicle_types ORDER BY lower(name), id`,
  );
  return rows;
}

/** Die Namen der aktiven Fahrzeugarten, wie Auswahllisten sie anbieten. */
export async function activeVehicleTypeNames(db: Queryable): Promise<string[]> {
  return (await listVehicleTypes(db))
    .filter((t) => t.active)
    .map((t) => t.name);
}

export async function createVehicleType(
  db: Db,
  raw: VehicleTypeInput,
  actor: string,
): Promise<VehicleTypeEntry> {
  const input = requireInput(raw);
  return db.transaction(async (tx) => {
    await lockTypes(tx);
    await assertNameFree(tx, input.name);
    const { rows } = await tx.query<Row>(
      `INSERT INTO vehicle_types (id, name) VALUES ($1, $2) RETURNING ${COLUMNS}`,
      [randomUUID(), input.name],
    );
    await appendSystemLogEntry(tx, {
      kind: "fahrzeugart-angelegt",
      actor,
      text: `Fahrzeugart „${input.name}“ angelegt`,
    });
    return rows[0];
  });
}

/** Umbenennen; die Fahrzeuge dieser Art tragen danach den neuen Namen. */
export async function updateVehicleType(
  db: Db,
  id: string,
  raw: VehicleTypeInput,
  actor: string,
): Promise<void> {
  const input = requireInput(raw);
  await db.transaction(async (tx) => {
    await lockTypes(tx);
    const before = await lockType(tx, id);
    if (before.name === input.name) return;
    await assertNameFree(tx, input.name, id);
    await tx.query("UPDATE vehicle_types SET name = $2 WHERE id = $1", [
      id,
      input.name,
    ]);
    await appendSystemLogEntry(tx, {
      kind: "fahrzeugart-geändert",
      actor,
      text: `Fahrzeugart „${before.name}“ umbenannt in „${input.name}“`,
    });
  });
}

/** Deaktivieren statt Löschen; Fahrzeuge behalten ihre Art. */
export async function setVehicleTypeActive(
  db: Db,
  id: string,
  active: boolean,
  actor: string,
): Promise<void> {
  if (typeof active !== "boolean") {
    throw new ValidationError("Ungültige Einstellung.");
  }
  await db.transaction(async (tx) => {
    const type = await lockType(tx, id);
    if (type.active === active) return;
    await tx.query("UPDATE vehicle_types SET active = $2 WHERE id = $1", [
      id,
      active,
    ]);
    await appendSystemLogEntry(tx, {
      kind: active ? "fahrzeugart-reaktiviert" : "fahrzeugart-deaktiviert",
      actor,
      text: `Fahrzeugart „${type.name}“ ${active ? "reaktiviert" : "deaktiviert"}`,
    });
  });
}

/**
 * Prüft die Art eines Fahrzeugs gegen die Stammdaten: Sie muss aktiv sein,
 * außer das Fahrzeug trägt sie schon (`current`).
 */
export async function assertVehicleTypeUsable(
  tx: Queryable,
  name: string,
  current?: string,
): Promise<void> {
  if (name === current) return;
  const { rows } = await tx.query<{ active: boolean }>(
    "SELECT active FROM vehicle_types WHERE name = $1 FOR SHARE",
    [name],
  );
  if (!rows[0]?.active) throw new ValidationError("Ungültiger Fahrzeugtyp.");
}
