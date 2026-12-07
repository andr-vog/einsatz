import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insertSession } from "@/server/auth/sessions";
import type { Db } from "@/server/db/db";
import { fileKeyStore } from "@/server/patient-records/key-store";
import {
  accountPatientDevice,
  createUhsCode,
  findPatientDevice,
  type PatientDevice,
  redeemPatientCode,
  unlockUhsDevice,
} from "@/server/patient-records/patient-devices";
import type { PatientContext } from "@/server/patient-records/records";
import { createStation } from "@/server/strength/stations";

/** Das Cookie eines UHS-Geräts außerhalb der Produktion. */
export const PATIENT_COOKIE = "einsatz_patienten";

/** Das Cookie der Sitzung eines Nutzers außerhalb der Produktion. */
export const SESSION_COOKIE = "einsatz_session";

/** Ein Schlüsselspeicher in einem eigenen Verzeichnis für einen Test. */
export const testKeyStore = () =>
  fileKeyStore(mkdtempSync(join(tmpdir(), "einsatz-patient-keys-")));

/** Der Kontext des Patientenprotokolls im Test: eine Datenbank für beides. */
export const testPatientContext = (
  db: Db,
  keys = testKeyStore(),
): PatientContext => ({ db, pdb: db, keys });

/** Eine UHS im Rahmeneinsatz. */
export async function aUhs(
  db: Db,
  frameOperationId: string,
  name = "UHS 1",
): Promise<string> {
  const station = await createStation(db, {
    frameOperationId,
    name,
    kind: "uhs",
    author: "anna",
  });
  return station.id;
}

/**
 * Meldet ein UHS-Gerät an (PIN 4711) und entsperrt es, wenn `operator`
 * gegeben ist; liefert das Token für das Cookie.
 */
export async function signInUhsDevice(
  db: Db,
  stationId: string,
  operator: string | null = "Anna",
): Promise<string> {
  const { code } = await createUhsCode(db, { stationId, actor: "chef" });
  const { token } = await redeemPatientCode(db, { code, pin: "4711" });
  if (operator) {
    const device = await findPatientDevice(db, token);
    if (!device) throw new Error("kein Gerät");
    await unlockUhsDevice(db, { deviceId: device.id, pin: "4711", operator });
  }
  return token;
}

/**
 * Ein Helfer mit eigenem Konto (Spezifikation 24), angemeldet und auf das
 * Fahrzeug `vehicleId` eingeteilt; ohne Fahrzeug auf ein eigenes, das nur
 * dafür direkt in der Tabelle entsteht (ohne ETB-Eintrag). Liefert das
 * Sitzungs-Token für {@link SESSION_COOKIE}, die Konto-Id und das Fahrzeug.
 */
export async function aHelperAccount(
  db: Db,
  frameOperationId: string,
  vehicleId: string | null = null,
  name = "Max Muster",
): Promise<{ token: string; userId: string; vehicleId: string }> {
  const vehicle = vehicleId ?? randomUUID();
  if (!vehicleId) {
    await db.query(
      `INSERT INTO frame_operation_vehicles (id, frame_operation_id, call_sign,
         vehicle_type, leaders, sub_leaders, crew)
       VALUES ($1, $2, $3, 'RTW', 0, 1, 2)`,
      [vehicle, frameOperationId, `RTW ${vehicle.slice(0, 4)}`],
    );
  }
  const { token, userId } = await anAssignedAccount(db, frameOperationId, {
    place: "fahrzeug",
    vehicleId: vehicle,
    function: "helfer",
    name,
  });
  return { token, userId, vehicleId: vehicle };
}

/**
 * Eine Person mit eigenem Konto, in die UHS `stationId` eingeteilt, als
 * UHS-Helfer oder UHS-Leitung; mit `secondFactor` entstand ihre Sitzung mit
 * zweitem Faktor.
 */
export async function aUhsAccount(
  db: Db,
  frameOperationId: string,
  stationId: string,
  options: {
    lead?: boolean;
    secondFactor?: boolean;
    name?: string;
  } = {},
): Promise<{ token: string; userId: string }> {
  return anAssignedAccount(db, frameOperationId, {
    place: "stelle",
    stationId,
    function: options.lead ? "uhs-leitung" : "uhs-helfer",
    name: options.name ?? (options.lead ? "Ute Leitung" : "Max Muster"),
    secondFactor: options.secondFactor,
  });
}

/**
 * Eine Person mit eigenem Konto (Rolle Helfer), in die Führung des
 * Rahmeneinsatzes eingeteilt, als Einsatzleitung oder Führungsassistenz; mit
 * `secondFactor` entstand ihre Sitzung mit zweitem Faktor.
 */
export function aLeadAccount(
  db: Db,
  frameOperationId: string,
  fn: "einsatzleitung" | "fuehrungsassistenz" = "einsatzleitung",
  { name = "Lea Lang", secondFactor = false } = {},
): Promise<{ token: string; userId: string }> {
  return anAssignedAccount(db, frameOperationId, {
    place: "fuehrung",
    function: fn,
    name,
    secondFactor,
  });
}

async function anAssignedAccount(
  db: Db,
  frameOperationId: string,
  input: {
    place: "fahrzeug" | "stelle" | "fuehrung";
    vehicleId?: string;
    stationId?: string;
    function: string;
    name: string;
    secondFactor?: boolean;
  },
): Promise<{ token: string; userId: string }> {
  const [firstName, ...rest] = input.name.split(" ");
  const lastName = rest.join(" ") || "Helfer";
  const unitId = randomUUID();
  await db.query(
    "INSERT INTO organizational_units (id, name, kind) VALUES ($1, $2, 'ortsverein')",
    [unitId, `OV ${unitId}`],
  );
  const userId = randomUUID();
  await db.query(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, organizational_unit_id)
     VALUES ($1, $2, 'x', 'helfer', $3, $4, $5)`,
    [userId, `h-${userId.slice(0, 8)}`, firstName, lastName, unitId],
  );
  await db.query(
    "INSERT INTO attendances (frame_operation_id, user_id) VALUES ($1, $2)",
    [frameOperationId, userId],
  );
  await db.query(
    `INSERT INTO assignments (id, frame_operation_id, user_id, place,
       frame_operation_vehicle_id, station_id, function, strength, started_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'E', 'chef')`,
    [
      randomUUID(),
      frameOperationId,
      userId,
      input.place,
      input.vehicleId ?? null,
      input.stationId ?? null,
      input.function,
    ],
  );
  const token = randomUUID();
  await insertSession(db, {
    token,
    userId,
    expiresAt: new Date(Date.now() + 3_600_000),
    secondFactor: input.secondFactor,
  });
  return { token, userId };
}

/** Das Helfergerät eines Helfers aus {@link aHelperAccount}. */
export async function aHelperDevice(
  db: Db,
  frameOperationId: string,
  vehicleId: string | null = null,
  name = "Max Muster",
): Promise<PatientDevice> {
  const { userId } = await aHelperAccount(
    db,
    frameOperationId,
    vehicleId,
    name,
  );
  const device = await accountPatientDevice(db, userId);
  if (!device) throw new Error("kein Helfergerät");
  return device;
}

/**
 * Meldet einen Helfer mit eigenem Konto an, der auf ein Fahrzeug eingeteilt
 * ist; liefert das Sitzungs-Token für {@link SESSION_COOKIE}.
 */
export async function signInHelperDevice(
  db: Db,
  frameOperationId: string,
  vehicleId: string | null = null,
): Promise<string> {
  return (await aHelperAccount(db, frameOperationId, vehicleId)).token;
}

/**
 * Ein Funktionskonto der Art Anzeige (Spezifikation 24, Etappe 3), mit
 * Sitzung; mit `frameOperationId` dem Rahmeneinsatz zugeteilt. Liefert das
 * Sitzungs-Token für {@link SESSION_COOKIE} und die Konto-Id.
 */
export async function aDisplayDevice(
  db: Db,
  frameOperationId: string | null = null,
  username = `Anzeige-${randomUUID().slice(0, 8)}`,
): Promise<{ token: string; userId: string }> {
  const userId = randomUUID();
  await db.query(
    `INSERT INTO users (id, username, password_hash, role, device_kind)
     VALUES ($1, $2, 'x', 'funktion', 'anzeige')`,
    [userId, username],
  );
  if (frameOperationId) {
    await db.query(
      `INSERT INTO device_allocations (id, frame_operation_id, user_id, started_by)
       VALUES ($1, $2, $3, 'chef')`,
      [randomUUID(), frameOperationId, userId],
    );
  }
  const token = randomUUID();
  await insertSession(db, {
    token,
    userId,
    expiresAt: new Date(Date.now() + 3_600_000),
    secondFactor: true,
  });
  return { token, userId };
}

/**
 * Ein UHS-Tablet als Funktionskonto (Spezifikation 24, Etappe 3b), mit
 * Sitzung mit zweitem Faktor; mit `stationId` dieser UHS zugeteilt.
 */
export function aUhsTablet(
  db: Db,
  frameOperationId: string,
  stationId: string | null,
  username = `UHS-Tablet-${randomUUID().slice(0, 8)}`,
): Promise<{ token: string; userId: string }> {
  return aStationTablet(db, "uhs", frameOperationId, stationId, username);
}

/**
 * Ein BR-Tablet als Funktionskonto (Spezifikation 24, Etappe 3c), mit
 * Sitzung ohne zweiten Faktor; mit `stationId` diesem Bereitstellungsraum
 * zugeteilt.
 */
export function aRoomTablet(
  db: Db,
  frameOperationId: string,
  stationId: string | null,
  username = `BR-Tablet-${randomUUID().slice(0, 8)}`,
): Promise<{ token: string; userId: string }> {
  return aStationTablet(
    db,
    "bereitstellungsraum",
    frameOperationId,
    stationId,
    username,
  );
}

async function aStationTablet(
  db: Db,
  kind: "uhs" | "bereitstellungsraum",
  frameOperationId: string,
  stationId: string | null,
  username: string,
): Promise<{ token: string; userId: string }> {
  const userId = randomUUID();
  await db.query(
    `INSERT INTO users (id, username, password_hash, role, device_kind)
     VALUES ($1, $2, 'x', 'funktion', $3)`,
    [userId, username, kind],
  );
  if (stationId) {
    await db.query(
      `INSERT INTO device_allocations
         (id, frame_operation_id, user_id, station_id, started_by)
       VALUES ($1, $2, $3, $4, 'chef')`,
      [randomUUID(), frameOperationId, userId, stationId],
    );
  }
  const token = randomUUID();
  await insertSession(db, {
    token,
    userId,
    expiresAt: new Date(Date.now() + 3_600_000),
    secondFactor: kind === "uhs",
  });
  return { token, userId };
}
