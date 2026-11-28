import { randomUUID } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import {
  assertObject,
  assertUuid,
  trimmedName,
  ValidationError,
} from "@/server/validation";

export const ORGANIZATIONAL_UNIT_KINDS = {
  ortsverein: "Ortsverein",
  bereitschaft: "Bereitschaft",
  seg: "SEG",
  sonstige: "sonstige",
} as const;

export type OrganizationalUnitKind = keyof typeof ORGANIZATIONAL_UNIT_KINDS;

export interface OrganizationalUnitInput {
  name: string;
  kind: OrganizationalUnitKind;
}

export interface OrganizationalUnit extends OrganizationalUnitInput {
  id: string;
  active: boolean;
}

interface Row {
  id: string;
  name: string;
  kind: OrganizationalUnitKind;
  active: boolean;
}

const toUnit = (row: Row): OrganizationalUnit => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  active: row.active,
});

const COLUMNS = "id, name, kind, active";

function requireInput(input: unknown): OrganizationalUnitInput {
  assertObject(input, "Ungültige Gliederung.");
  const name = trimmedName(input.name, "Der Name der Gliederung");
  if (!name) {
    throw new ValidationError("Der Name der Gliederung darf nicht leer sein.");
  }
  if (
    typeof input.kind !== "string" ||
    !Object.hasOwn(ORGANIZATIONAL_UNIT_KINDS, input.kind)
  ) {
    throw new ValidationError("Ungültige Art der Gliederung.");
  }
  return { name, kind: input.kind as OrganizationalUnitKind };
}

async function assertNameFree(tx: Queryable, name: string, exceptId?: string) {
  const { rows } = await tx.query(
    "SELECT id FROM organizational_units WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2",
    [name, exceptId ?? null],
  );
  if (rows.length > 0) {
    throw new ValidationError(`Die Gliederung „${name}“ gibt es schon.`);
  }
}

async function lockUnit(tx: Queryable, id: string): Promise<Row> {
  assertUuid(id);
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM organizational_units WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw new ValidationError("Gliederung nicht gefunden.");
  return rows[0];
}

export async function listOrganizationalUnits(
  db: Queryable,
): Promise<OrganizationalUnit[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM organizational_units ORDER BY lower(name), id`,
  );
  return rows.map(toUnit);
}

export async function createOrganizationalUnit(
  db: Db,
  raw: OrganizationalUnitInput,
  actor: string,
): Promise<OrganizationalUnit> {
  const input = requireInput(raw);
  return db.transaction(async (tx) => {
    await tx.query(
      "LOCK TABLE organizational_units IN SHARE ROW EXCLUSIVE MODE",
    );
    await assertNameFree(tx, input.name);
    const { rows } = await tx.query<Row>(
      `INSERT INTO organizational_units (id, name, kind) VALUES ($1, $2, $3)
       RETURNING ${COLUMNS}`,
      [randomUUID(), input.name, input.kind],
    );
    await appendSystemLogEntry(tx, {
      kind: "gliederung-angelegt",
      actor,
      text: `Gliederung „${input.name}“ (${ORGANIZATIONAL_UNIT_KINDS[input.kind]}) angelegt`,
    });
    return toUnit(rows[0]);
  });
}

export async function updateOrganizationalUnit(
  db: Db,
  id: string,
  raw: OrganizationalUnitInput,
  actor: string,
): Promise<void> {
  const input = requireInput(raw);
  await db.transaction(async (tx) => {
    await tx.query(
      "LOCK TABLE organizational_units IN SHARE ROW EXCLUSIVE MODE",
    );
    const before = await lockUnit(tx, id);
    const changes: string[] = [];
    if (before.name !== input.name) changes.push(`Name „${input.name}“`);
    if (before.kind !== input.kind) {
      changes.push(`Art ${ORGANIZATIONAL_UNIT_KINDS[input.kind]}`);
    }
    if (changes.length === 0) return;
    await assertNameFree(tx, input.name, id);
    await tx.query(
      "UPDATE organizational_units SET name = $2, kind = $3 WHERE id = $1",
      [id, input.name, input.kind],
    );
    await appendSystemLogEntry(tx, {
      kind: "gliederung-geändert",
      actor,
      text: `Gliederung „${before.name}“ geändert: ${changes.join(", ")}`,
    });
  });
}

/** Deaktivieren statt Löschen; Fahrzeuge behalten ihre Gliederung. */
export async function setOrganizationalUnitActive(
  db: Db,
  id: string,
  active: boolean,
  actor: string,
): Promise<void> {
  if (typeof active !== "boolean") {
    throw new ValidationError("Ungültige Einstellung.");
  }
  await db.transaction(async (tx) => {
    const unit = await lockUnit(tx, id);
    if (unit.active === active) return;
    await tx.query(
      "UPDATE organizational_units SET active = $2 WHERE id = $1",
      [id, active],
    );
    await appendSystemLogEntry(tx, {
      kind: active ? "gliederung-reaktiviert" : "gliederung-deaktiviert",
      actor,
      text: `Gliederung „${unit.name}“ ${active ? "reaktiviert" : "deaktiviert"}`,
    });
  });
}
