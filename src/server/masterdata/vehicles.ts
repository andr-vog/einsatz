import { randomUUID } from "node:crypto";
import type { SymbolComposition } from "@/map/composition";
import type { Crew } from "@/masterdata/master-data";
import type { Db, Queryable } from "@/server/db/db";
import { assertComposition } from "@/server/mapsymbols/map-symbols";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import {
  assertObject,
  assertUuid,
  trimmedName,
  ValidationError,
} from "@/server/validation";
import { formatStrength } from "@/strength/strength";
import { assertVehicleTypeUsable } from "./vehicle-types";

export interface VehicleInput {
  callSign: string;
  vehicleType: string;
  organizationalUnitId: string | null;
  defaultCrew: Crew;
  composition: SymbolComposition | null;
  /** Den Namen holt der Aufrufer bei Traccar; er wird als Momentaufnahme gespeichert. */
  traccarDevice: { id: number; name: string } | null;
}

export interface Vehicle {
  id: string;
  callSign: string;
  vehicleType: string;
  organizationalUnitId: string | null;
  defaultCrew: Crew;
  composition: SymbolComposition | null;
  traccarDeviceId: number | null;
  traccarDeviceName: string | null;
  active: boolean;
}

interface Row {
  id: string;
  call_sign: string;
  vehicle_type: string;
  organizational_unit_id: string | null;
  default_leaders: number;
  default_sub_leaders: number;
  default_crew: number;
  composition: SymbolComposition | null;
  traccar_device_id: number | null;
  traccar_device_name: string | null;
  active: boolean;
}

const toVehicle = (row: Row): Vehicle => ({
  id: row.id,
  callSign: row.call_sign,
  vehicleType: row.vehicle_type,
  organizationalUnitId: row.organizational_unit_id,
  defaultCrew: {
    leaders: row.default_leaders,
    subLeaders: row.default_sub_leaders,
    crew: row.default_crew,
  },
  composition: row.composition,
  traccarDeviceId: row.traccar_device_id,
  traccarDeviceName: row.traccar_device_name,
  active: row.active,
});

const COLUMNS =
  "id, call_sign, vehicle_type, organizational_unit_id, default_leaders, default_sub_leaders, default_crew, composition, traccar_device_id, traccar_device_name, active";

const MAX_CREW = 99;
const INVALID_CREW = `Die Besatzung muss aus ganzen Zahlen von 0 bis ${MAX_CREW} bestehen.`;
const MAX_DEVICE_NAME_LENGTH = 200;

const isCount = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_CREW;

/** Eine Besatzung F/UF/E aus ganzen Zahlen von 0 bis 99, sonst wirft sie. */
export function requireCrew(value: unknown): Crew {
  assertObject(value, INVALID_CREW);
  const { leaders, subLeaders, crew } = value;
  if (!isCount(leaders) || !isCount(subLeaders) || !isCount(crew)) {
    throw new ValidationError(INVALID_CREW);
  }
  return { leaders, subLeaders, crew };
}

function requireInput(input: unknown): VehicleInput {
  assertObject(input, "Ungültiges Fahrzeug.");
  const callSign = trimmedName(input.callSign, "Der Funkrufname");
  if (!callSign) {
    throw new ValidationError("Der Funkrufname darf nicht leer sein.");
  }
  // Ob es die Art in den Stammdaten gibt, prüft die Transaktion.
  if (typeof input.vehicleType !== "string") {
    throw new ValidationError("Ungültiger Fahrzeugtyp.");
  }
  if (input.organizationalUnitId !== null) {
    assertUuid(input.organizationalUnitId);
  }
  const defaultCrew = requireCrew(input.defaultCrew);
  if (input.composition !== null) {
    assertComposition(input.composition as SymbolComposition);
  }
  return {
    callSign,
    vehicleType: input.vehicleType,
    organizationalUnitId: input.organizationalUnitId as string | null,
    defaultCrew,
    composition: input.composition as SymbolComposition | null,
    traccarDevice: requireDevice(input.traccarDevice),
  };
}

function requireDevice(device: unknown): VehicleInput["traccarDevice"] {
  if (device === null) return null;
  assertObject(device, "Ungültiges Traccar-Gerät.");
  const { id, name } = device;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    throw new ValidationError("Ungültiges Traccar-Gerät.");
  }
  if (typeof name !== "string" || name.length > MAX_DEVICE_NAME_LENGTH) {
    throw new ValidationError("Ungültiges Traccar-Gerät.");
  }
  return { id, name };
}

const formatDevice = (device: VehicleInput["traccarDevice"]) =>
  device ? `„${device.name}“ (ID ${device.id})` : "keins";

/**
 * Prüft, was über das eigene Fahrzeug hinaus gilt: freier Funkrufname,
 * aktive Gliederung, freies Traccar-Gerät. Liefert den Namen der Gliederung.
 * Die bisherige Gliederung von `self` darf deaktiviert sein: Ein Fahrzeug
 * behält seine Gliederung.
 */
async function checkAgainstOthers(
  tx: Queryable,
  input: VehicleInput,
  self: { id: string; unitId: string | null } | null,
): Promise<string | null> {
  const { rows: sameName } = await tx.query(
    "SELECT id FROM vehicles WHERE lower(call_sign) = lower($1) AND id IS DISTINCT FROM $2",
    [input.callSign, self?.id ?? null],
  );
  if (sameName.length > 0) {
    throw new ValidationError(
      `Ein Fahrzeug mit dem Funkrufnamen „${input.callSign}“ gibt es schon.`,
    );
  }
  let unitName: string | null = null;
  if (input.organizationalUnitId !== null) {
    const { rows } = await tx.query<{ name: string; active: boolean }>(
      "SELECT name, active FROM organizational_units WHERE id = $1",
      [input.organizationalUnitId],
    );
    const kept = input.organizationalUnitId === self?.unitId;
    if (!rows[0] || (!rows[0].active && !kept)) {
      throw new ValidationError("Gliederung nicht gefunden oder deaktiviert.");
    }
    unitName = rows[0].name;
  }
  if (input.traccarDevice) {
    await assertDeviceFree(tx, input.traccarDevice.id, self?.id ?? null);
  }
  return unitName;
}

async function assertDeviceFree(
  tx: Queryable,
  deviceId: number,
  exceptId: string | null,
) {
  const { rows } = await tx.query<{ call_sign: string }>(
    `SELECT call_sign FROM vehicles
      WHERE traccar_device_id = $1 AND active AND id IS DISTINCT FROM $2`,
    [deviceId, exceptId],
  );
  if (rows[0]) {
    throw new ValidationError(
      `Das Traccar-Gerät ist schon mit dem Fahrzeug „${rows[0].call_sign}“ verknüpft.`,
    );
  }
}

async function lockVehicle(tx: Queryable, id: string): Promise<Row> {
  assertUuid(id);
  const { rows } = await tx.query<Row>(
    `SELECT ${COLUMNS} FROM vehicles WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) throw new ValidationError("Fahrzeug nicht gefunden.");
  return rows[0];
}

// Funkrufnamen und Traccar-Geräte sind über alle Fahrzeuge eindeutig; die
// Sperre lässt zwei gleichzeitige Änderungen nicht beide die Prüfung bestehen.
const lockVehicles = (tx: Queryable) =>
  tx.query("LOCK TABLE vehicles IN SHARE ROW EXCLUSIVE MODE");

export async function listVehicles(db: Queryable): Promise<Vehicle[]> {
  const { rows } = await db.query<Row>(
    `SELECT ${COLUMNS} FROM vehicles ORDER BY lower(call_sign), id`,
  );
  return rows.map(toVehicle);
}

export async function createVehicle(
  db: Db,
  raw: VehicleInput,
  actor: string,
): Promise<Vehicle> {
  const input = requireInput(raw);
  return db.transaction(async (tx) => {
    await lockVehicles(tx);
    await assertVehicleTypeUsable(tx, input.vehicleType);
    const unitName = await checkAgainstOthers(tx, input, null);
    const { rows } = await tx.query<Row>(
      `INSERT INTO vehicles (id, call_sign, vehicle_type, organizational_unit_id,
         default_leaders, default_sub_leaders, default_crew, composition,
         traccar_device_id, traccar_device_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING ${COLUMNS}`,
      [randomUUID(), ...columnValues(input)],
    );
    const details = [
      unitName && `Gliederung „${unitName}“`,
      `Besatzung ${formatStrength(input.defaultCrew)}`,
      input.traccarDevice &&
        `Traccar-Gerät ${formatDevice(input.traccarDevice)}`,
    ].filter(Boolean);
    await appendSystemLogEntry(tx, {
      kind: "fahrzeug-angelegt",
      actor,
      text: `Fahrzeug „${input.callSign}“ (${input.vehicleType}) angelegt, ${details.join(", ")}`,
    });
    return toVehicle(rows[0]);
  });
}

export async function updateVehicle(
  db: Db,
  id: string,
  raw: VehicleInput,
  actor: string,
): Promise<void> {
  const input = requireInput(raw);
  await db.transaction(async (tx) => {
    await lockVehicles(tx);
    const before = toVehicle(await lockVehicle(tx, id));
    await assertVehicleTypeUsable(tx, input.vehicleType, before.vehicleType);
    const unitName = await checkAgainstOthers(tx, input, {
      id,
      unitId: before.organizationalUnitId,
    });
    const changes = describeChanges(before, input, unitName);
    if (changes.length === 0) return;
    await tx.query(
      `UPDATE vehicles
          SET call_sign = $2, vehicle_type = $3, organizational_unit_id = $4,
              default_leaders = $5, default_sub_leaders = $6, default_crew = $7,
              composition = $8, traccar_device_id = $9, traccar_device_name = $10
        WHERE id = $1`,
      [id, ...columnValues(input)],
    );
    await appendSystemLogEntry(tx, {
      kind: "fahrzeug-geändert",
      actor,
      text: `Fahrzeug „${before.callSign}“ geändert: ${changes.join(", ")}`,
    });
  });
}

/**
 * Deaktivieren statt Löschen. Ein deaktiviertes Fahrzeug gibt sein
 * Traccar-Gerät frei; reaktivieren geht nur, solange es noch frei ist.
 */
export async function setVehicleActive(
  db: Db,
  id: string,
  active: boolean,
  actor: string,
): Promise<void> {
  if (typeof active !== "boolean") {
    throw new ValidationError("Ungültige Einstellung.");
  }
  await db.transaction(async (tx) => {
    await lockVehicles(tx);
    const vehicle = await lockVehicle(tx, id);
    if (vehicle.active === active) return;
    if (active && vehicle.traccar_device_id !== null) {
      await assertDeviceFree(tx, vehicle.traccar_device_id, id);
    }
    await tx.query("UPDATE vehicles SET active = $2 WHERE id = $1", [
      id,
      active,
    ]);
    await appendSystemLogEntry(tx, {
      kind: active ? "fahrzeug-reaktiviert" : "fahrzeug-deaktiviert",
      actor,
      text: `Fahrzeug „${vehicle.call_sign}“ ${active ? "reaktiviert" : "deaktiviert"}`,
    });
  });
}

const columnValues = (input: VehicleInput) => [
  input.callSign,
  input.vehicleType,
  input.organizationalUnitId,
  input.defaultCrew.leaders,
  input.defaultCrew.subLeaders,
  input.defaultCrew.crew,
  input.composition === null ? null : JSON.stringify(input.composition),
  input.traccarDevice?.id ?? null,
  input.traccarDevice?.name ?? null,
];

function describeChanges(
  before: Vehicle,
  input: VehicleInput,
  unitName: string | null,
): string[] {
  const changes: string[] = [];
  if (before.callSign !== input.callSign) {
    changes.push(`Funkrufname „${input.callSign}“`);
  }
  if (before.vehicleType !== input.vehicleType) {
    changes.push(`Typ ${input.vehicleType}`);
  }
  if (before.organizationalUnitId !== input.organizationalUnitId) {
    changes.push(unitName ? `Gliederung „${unitName}“` : "Gliederung keine");
  }
  if (
    formatStrength(before.defaultCrew) !== formatStrength(input.defaultCrew)
  ) {
    changes.push(`Besatzung ${formatStrength(input.defaultCrew)}`);
  }
  if (
    JSON.stringify(before.composition) !== JSON.stringify(input.composition)
  ) {
    changes.push("taktisches Zeichen");
  }
  if (
    before.traccarDeviceId !== (input.traccarDevice?.id ?? null) ||
    before.traccarDeviceName !== (input.traccarDevice?.name ?? null)
  ) {
    changes.push(`Traccar-Gerät ${formatDevice(input.traccarDevice)}`);
  }
  return changes;
}
