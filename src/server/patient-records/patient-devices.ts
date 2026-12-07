import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import {
  PATIENT_DEVICE_SIGNED_OUT,
  UHS_DEVICE_LOCKED,
  UHS_LOCK_AFTER_MS,
} from "@/patient-records/device-messages";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { helferDisplayName } from "@/server/helfer/helfer-names";
import { assertUuid, ValidationError } from "@/server/validation";

/**
 * UHS- und Helfergeräte des Patientenprotokolls (Spezifikation 20,
 * Entscheidung 3, und Spezifikation 24). Seit Spezifikation 24 gibt es keine
 * QR-Codes mehr, mit denen sich ein Gerät ohne Konto anmeldet; jedes Gerät
 * hängt an einem Konto und gilt, so lange dessen Einteilung bzw. Zuteilung
 * besteht:
 *
 * - Ein **Helfergerät** sieht nur die eigenen Protokolle: Wer mit seinem
 *   Konto auf ein Fahrzeug oder einen Trupp eingeteilt ist, bekommt je
 *   Fahrzeug eines ({@link accountPatientDevice}). Ist das Fahrzeug einem
 *   Einsatz zugewiesen, gehören neue Protokolle zu diesem Einsatz; andere
 *   Einsätze sieht es nicht.
 * - Ein **UHS-Gerät** sieht die Protokolle seiner UHS: am Konto einer in die
 *   UHS eingeteilten Person, oder als **UHS-Tablet** (Funktionskonto, das die
 *   Führung der UHS zuteilt) mit Bildschirmsperre, die nach
 *   {@link UHS_LOCK_AFTER_MS} ohne Bedienung greift; entsperrt wird es mit
 *   Name und persönlicher Tablet-PIN ({@link tabletPatientDevice}).
 */

export type PatientDeviceKind = "uhs" | "helfer";

/** Nach so vielen falschen PINs hintereinander endet die Zuteilung des UHS-Tablets. */
export const PIN_MAX_FAILURES = 5;

export { PATIENT_DEVICE_SIGNED_OUT, UHS_DEVICE_LOCKED, UHS_LOCK_AFTER_MS };

const WRONG_PIN = "Die PIN stimmt nicht.";

/** Ein angemeldetes Gerät, wie eine Action oder Seite es sieht. */
export interface PatientDevice {
  id: string;
  kind: PatientDeviceKind;
  frameOperationId: string;
  /** UHS-Gerät: seine UHS; Helfergerät: null. */
  stationId: string | null;
  stationName: string | null;
  number: number;
  /** Helfergerät: der Name des Helfers. */
  holderName: string | null;
  /** UHS-Gerät: ob die Bildschirmsperre greift. */
  locked: boolean;
  /** UHS-Gerät: wer es seit dem Entsperren bedient. */
  operator: string | null;
  /**
   * Helfergerät: das Fahrzeug, dem der Helfer fest zugeteilt ist, mit dem
   * offenen Einsatz, dem es gerade zugewiesen ist; sonst null.
   */
  vehicle: PatientDeviceVehicle | null;
  /** Gerät am Konto einer eingeteilten Person (Spezifikation 24). */
  viaAccount: boolean;
  /**
   * UHS über das Konto als UHS-Helfer: liest Abgeschlossenes oder
   * Übergebenes nur noch 20 Minuten und pflegt keine Bereiche.
   */
  uhsHelper: boolean;
  /** UHS-Leitung über das Konto: nur mit zweitem Faktor in der Sitzung. */
  needsSecondFactor: boolean;
  /**
   * UHS-Tablet als Funktionskonto (Spezifikation 24, Etappe 3b): entsperrt
   * mit Name und persönlicher Tablet-PIN einer in die UHS eingeteilten
   * Person, deren Funktion dann gilt.
   */
  tablet?: boolean;
}

/** Das Fahrzeug eines Helfergeräts. */
export interface PatientDeviceVehicle {
  id: string;
  callSign: string;
  /** Der offene Einsatz, dem das Fahrzeug zugewiesen ist (alarmiert). */
  incidentId: string | null;
}

/** „UHS-Gerät 2“ bzw. „Helfergerät 3“: das Gerät im Lesezugriffs-Protokoll. */
export const deviceName = (device: {
  kind: PatientDeviceKind;
  number: number;
  viaAccount?: boolean;
}): string =>
  device.viaAccount
    ? "eigenes Konto"
    : device.kind === "uhs"
      ? `UHS-Gerät ${device.number}`
      : `Helfergerät ${device.number}`;

/**
 * Wer schreibt oder liest, als Momentaufnahme: „UHS 1 · UHS-Gerät 2 · Anna“
 * bzw. „Helfer 3 · Max Muster“.
 */
export function deviceActor(device: PatientDevice): string {
  const label = deviceLabel(device);
  if (device.viaAccount) return label;
  return device.kind === "uhs" && device.operator
    ? `${label} · ${device.operator}`
    : label;
}

/**
 * „UHS 1 · UHS-Gerät 2“ bzw. „Helfer 3 · Max Muster“, mit Fahrzeug „Helfer 3 ·
 * Max Muster · RTW 1“: der Kopf des Geräts.
 */
export function deviceLabel(device: PatientDevice): string {
  // UHS-Tablet als Funktionskonto: „UHS 1 · UHS-Tablet-1“.
  if (device.tablet) return `${device.stationName} · ${device.holderName}`;
  // Über das Konto in der UHS: „UHS 1 · Lea Lang (STM)“.
  if (device.kind === "uhs" && device.viaAccount) {
    return `${device.stationName} · ${device.holderName}`;
  }
  if (device.kind === "uhs")
    return `${device.stationName} · ${deviceName(device)}`;
  // Über das Konto: „Vico Vogelgesang (STM) · RTW 1/83-1“.
  return `${device.holderName} · ${device.vehicle?.callSign}`;
}

/** Nur Hashes liegen in der Datenbank. */
const hash = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

const secret = (): string => randomBytes(32).toString("base64url");

/** Die PIN als scrypt-Hash mit Salz; vier bis acht Ziffern. */
function hashPin(pin: string): string {
  const salt = randomBytes(16);
  return `s1:${salt.toString("base64")}:${scryptSync(pin, salt, 32).toString("base64")}`;
}

function pinMatches(pin: string, stored: string): boolean {
  const [format, salt, expected] = stored.split(":");
  if (format !== "s1" || !salt || !expected) return false;
  const actual = scryptSync(pin, Buffer.from(salt, "base64"), 32);
  return timingSafeEqual(actual, Buffer.from(expected, "base64"));
}

function requirePin(pin: unknown): string {
  if (typeof pin !== "string" || !/^[0-9]{4,8}$/.test(pin)) {
    throw new ValidationError("Die PIN hat vier bis acht Ziffern.");
  }
  return pin;
}

interface DeviceRow {
  id: string;
  kind: PatientDeviceKind;
  frame_operation_id: string;
  station_id: string | null;
  station_name: string | null;
  number: number;
  holder_name: string | null;
  operator: string | null;
  unlocked_until: Date | string | null;
  last_used_at: Date | string;
  vehicle_id: string | null;
  call_sign: string | null;
  incident_id: string | null;
  user_id: string | null;
}

const toDevice = (row: DeviceRow): PatientDevice => ({
  id: row.id,
  kind: row.kind,
  frameOperationId: row.frame_operation_id,
  stationId: row.station_id,
  stationName: row.station_name,
  number: row.number,
  holderName: row.holder_name,
  // Ein Gerät am Konto hat keine Sperre: Es ist das Handy der Person. Die
  // Sperre des UHS-Tablets setzt tabletPatientDevice.
  locked: false,
  operator: row.kind === "uhs" ? row.operator : null,
  vehicle:
    row.vehicle_id === null
      ? null
      : {
          id: row.vehicle_id,
          callSign: row.call_sign as string,
          incidentId: row.incident_id,
        },
  viaAccount: row.user_id !== null,
  uhsHelper: false,
  needsSecondFactor: false,
});

/**
 * Das Gerät am Konto `userId` (Spezifikation 24): Ist die Person in einem
 * offenen Rahmeneinsatz auf ein Fahrzeug oder einen Trupp eingeteilt, ist es
 * ein Helfergerät; ist sie in eine UHS eingeteilt, ein UHS-Gerät dieser UHS,
 * als UHS-Helfer mit begrenztem Lesen, als UHS-Leitung wie ein UHS-Tablet,
 * aber nur mit zweitem Faktor ({@link PatientDevice.needsSecondFactor}). Je
 * Konto und Stelle gibt es ein Gerät; beim ersten Mal wird es angelegt und
 * steht im technischen Einsatzprotokoll. Ohne solche Einteilung null: Mit
 * der Einteilung endet der Zugriff.
 */
export async function accountPatientDevice(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<PatientDevice | null> {
  const assignment = await deviceAssignmentOf(db, userId);
  if (!assignment) return null;
  const existing = await accountDeviceRow(db, userId, assignment);
  if (existing) return withRole(toDevice(existing), assignment);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, assignment.frameOperationId);
    // Unter der Sperre noch einmal: ein gleichzeitiger Aufruf war schneller,
    // oder die Einteilung hat sich inzwischen geändert.
    const current = await deviceAssignmentOf(tx, userId);
    if (
      current?.placeId !== assignment.placeId ||
      (await accountDeviceRow(tx, userId, assignment))
    ) {
      return;
    }
    const uhs = assignment.place === "uhs";
    const {
      rows: [next],
    } = await tx.query<{ number: number }>(
      uhs
        ? `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM patient_devices
            WHERE kind = 'uhs' AND station_id = $1`
        : `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM patient_devices
            WHERE kind = 'helfer' AND frame_operation_id = $1`,
      [uhs ? assignment.placeId : assignment.frameOperationId],
    );
    await tx.query(
      `INSERT INTO patient_devices
         (id, frame_operation_id, kind, code_hash, code_expires_at, created_at,
          created_by, number, session_hash, signed_in_at, last_used_at,
          holder_name, frame_operation_vehicle_id, station_id, user_id)
       VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $5, $5, $9, $10, $11, $12)`,
      [
        randomUUID(),
        assignment.frameOperationId,
        uhs ? "uhs" : "helfer",
        // Weder Code noch Sitzung werden je ausgegeben: Das Gerät gibt es
        // nur über die Anmeldung des Kontos.
        hash(secret()),
        now,
        assignment.username,
        next.number,
        hash(secret()),
        assignment.name,
        uhs ? null : assignment.placeId,
        uhs ? assignment.placeId : null,
        userId,
      ],
    );
    await appendLogEntry(tx, {
      frameOperationId: assignment.frameOperationId,
      kind: "patientengerät-angemeldet",
      actor: assignment.username,
      text: uhs
        ? `${assignment.name} arbeitet als ${assignment.function === "uhs-leitung" ? "UHS-Leitung" : "UHS-Helfer"} in „${assignment.placeName}“ über das eigene Konto`
        : `${assignment.name} erfasst Patienten auf „${assignment.placeName}“ über das eigene Konto`,
    });
  });
  const created = await accountDeviceRow(db, userId, assignment);
  return created ? withRole(toDevice(created), assignment) : null;
}

/** Die Rolle in der UHS folgt der Einteilung, wie sie jetzt ist. */
const withRole = (
  device: PatientDevice,
  assignment: DeviceAssignment,
): PatientDevice =>
  assignment.place === "uhs"
    ? {
        ...device,
        uhsHelper: assignment.function !== "uhs-leitung",
        needsSecondFactor: assignment.function === "uhs-leitung",
      }
    : device;

interface DeviceAssignment {
  frameOperationId: string;
  place: "fahrzeug" | "uhs";
  /** Das eingesetzte Fahrzeug bzw. die UHS (Stelle). */
  placeId: string;
  placeName: string;
  function: string;
  username: string;
  name: string;
}

/**
 * Die Einteilung auf ein Fahrzeug oder in eine UHS in einem offenen
 * Rahmeneinsatz; Führung und Bereitstellungsraum haben kein Gerät.
 */
async function deviceAssignmentOf(
  db: Queryable,
  userId: string,
): Promise<DeviceAssignment | null> {
  const { rows } = await db.query<{
    frame_operation_id: string;
    place: "fahrzeug" | "stelle";
    vehicle_id: string | null;
    station_id: string | null;
    place_name: string;
    function: string;
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
  }>(
    `SELECT a.frame_operation_id, a.place,
            a.frame_operation_vehicle_id AS vehicle_id, a.station_id,
            COALESCE(v.call_sign, s.name) AS place_name, a.function,
            u.username, u.first_name, u.last_name, o.abbreviation
       FROM assignments a
       JOIN frame_operations f ON f.id = a.frame_operation_id
       LEFT JOIN frame_operation_vehicles v
         ON v.id = a.frame_operation_vehicle_id AND v.released_at IS NULL
       LEFT JOIN stations s ON s.id = a.station_id AND s.kind = 'uhs'
       JOIN users u ON u.id = a.user_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE a.user_id = $1 AND a.ended_at IS NULL
        AND ((a.place = 'fahrzeug' AND v.id IS NOT NULL)
          OR (a.place = 'stelle' AND s.id IS NOT NULL))
        AND f.status <> 'closed' AND u.deactivated_at IS NULL
      ORDER BY a.started_at DESC
      LIMIT 1`,
    [userId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    frameOperationId: row.frame_operation_id,
    place: row.place === "fahrzeug" ? "fahrzeug" : "uhs",
    placeId: (row.vehicle_id ?? row.station_id) as string,
    placeName: row.place_name,
    function: row.function,
    username: row.username,
    name:
      row.first_name && row.last_name
        ? helferDisplayName({
            firstName: row.first_name,
            lastName: row.last_name,
            abbreviation: row.abbreviation,
          })
        : row.username,
  };
}

async function accountDeviceRow(
  db: Queryable,
  userId: string,
  assignment: DeviceAssignment,
): Promise<DeviceRow | null> {
  const { rows } = await db.query<DeviceRow>(
    `SELECT d.id, d.kind, d.frame_operation_id, d.station_id,
            s.name AS station_name, d.number, d.holder_name, NULL AS operator,
            d.unlocked_until, d.last_used_at,
            d.frame_operation_vehicle_id AS vehicle_id, v.call_sign,
            v.incident_id, d.user_id
       FROM patient_devices d
       LEFT JOIN frame_operation_vehicles v ON v.id = d.frame_operation_vehicle_id
       LEFT JOIN stations s ON s.id = d.station_id
      WHERE d.user_id = $1 AND d.revoked_at IS NULL
        AND (d.frame_operation_vehicle_id = $2 OR d.station_id = $2)`,
    [userId, assignment.placeId],
  );
  return rows[0] ?? null;
}

/*
 * UHS-Tablet als Funktionskonto (Spezifikation 24, Etappe 3b): Ein
 * Funktionskonto der Art „uhs“, das die Führung einer UHS zuteilt, arbeitet
 * dort wie ein UHS-Gerät mit Sperre. Entsperrt wird es mit dem Namen einer in
 * diese UHS eingeteilten Person und deren persönlicher Tablet-PIN; ihre
 * Funktion (UHS-Leitung oder UHS-Helfer) gilt, bis es wieder sperrt.
 */

/** Eine Person, die das Tablet entsperren darf. */
export interface TabletOperator {
  userId: string;
  name: string;
  /** Ob sie eine Tablet-PIN gesetzt hat. */
  hasPin: boolean;
}

/** Wer in die UHS eingeteilt ist, mit Funktion, nach Name. */
async function peopleOfUhs(
  db: Queryable,
  stationId: string,
): Promise<(TabletOperator & { function: string; pinHash: string | null })[]> {
  const { rows } = await db.query<{
    id: string;
    username: string;
    first_name: string | null;
    last_name: string | null;
    abbreviation: string | null;
    device_pin_hash: string | null;
    function: string;
  }>(
    `SELECT u.id, u.username, u.first_name, u.last_name, o.abbreviation,
            u.device_pin_hash, a.function
       FROM assignments a
       JOIN users u ON u.id = a.user_id
       JOIN frame_operations f ON f.id = a.frame_operation_id
       LEFT JOIN organizational_units o ON o.id = u.organizational_unit_id
      WHERE a.station_id = $1 AND a.place = 'stelle' AND a.ended_at IS NULL
        AND f.status <> 'closed' AND u.deactivated_at IS NULL`,
    [stationId],
  );
  return rows
    .map((r) => ({
      userId: r.id,
      name:
        r.first_name && r.last_name
          ? helferDisplayName({
              firstName: r.first_name,
              lastName: r.last_name,
              abbreviation: r.abbreviation,
            })
          : r.username,
      hasPin: r.device_pin_hash !== null,
      function: r.function,
      pinHash: r.device_pin_hash,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/** Wer das Tablet entsperren darf: die in seine UHS Eingeteilten. */
export async function tabletOperators(
  db: Queryable,
  device: PatientDevice,
): Promise<TabletOperator[]> {
  if (!device.tablet || !device.stationId) return [];
  return (await peopleOfUhs(db, device.stationId)).map(
    ({ userId, name, hasPin }) => ({ userId, name, hasPin }),
  );
}

/**
 * Das UHS-Gerät des Funktionskontos `userId`, solange es einer UHS eines
 * offenen Rahmeneinsatzes zugeteilt ist; je Konto und UHS gibt es eines,
 * beim ersten Mal angelegt. Gesperrt, solange niemand entsperrt hat oder
 * die Person, die entsperrte, nicht mehr in die UHS eingeteilt ist.
 */
export async function tabletPatientDevice(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<PatientDevice | null> {
  const allocation = await tabletAllocationOf(db, userId);
  if (!allocation) return null;
  let row = await tabletRow(db, userId, allocation.stationId);
  if (!row) {
    await db.transaction(async (tx) => {
      await lockOpenFrameOperation(tx, allocation.frameOperationId);
      if (await tabletRow(tx, userId, allocation.stationId)) return;
      const {
        rows: [next],
      } = await tx.query<{ number: number }>(
        `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM patient_devices
          WHERE kind = 'uhs' AND station_id = $1`,
        [allocation.stationId],
      );
      await tx.query(
        `INSERT INTO patient_devices
           (id, frame_operation_id, kind, code_hash, code_expires_at, created_at,
            created_by, number, session_hash, signed_in_at, last_used_at,
            holder_name, station_id, user_id)
         VALUES ($1, $2, 'uhs', $3, $4, $4, $5, $6, $7, $4, $4, $5, $8, $9)`,
        [
          randomUUID(),
          allocation.frameOperationId,
          // Weder Code noch Sitzung werden je ausgegeben: Das Tablet gibt es
          // nur über die Anmeldung seines Funktionskontos.
          hash(secret()),
          now,
          allocation.username,
          next.number,
          hash(secret()),
          allocation.stationId,
          userId,
        ],
      );
      await appendLogEntry(tx, {
        frameOperationId: allocation.frameOperationId,
        kind: "patientengerät-angemeldet",
        actor: allocation.username,
        text: `UHS-Tablet „${allocation.username}“ arbeitet in „${allocation.stationName}“`,
      });
    });
    row = await tabletRow(db, userId, allocation.stationId);
    if (!row) return null;
  }
  const device: PatientDevice = {
    ...toDevice(row),
    viaAccount: false,
    tablet: true,
  };
  const unlocked =
    row.unlocked_until !== null &&
    new Date(row.unlocked_until).getTime() > now.getTime();
  const operator = unlocked
    ? (await peopleOfUhs(db, allocation.stationId)).find(
        (p) => p.userId === row.operator_user_id,
      )
    : undefined;
  if (!operator) {
    return { ...device, locked: true, operator: null };
  }
  return {
    ...device,
    locked: false,
    operator: operator.name,
    uhsHelper: operator.function !== "uhs-leitung",
  };
}

/**
 * Entsperrt das UHS-Tablet für eine in seine UHS eingeteilte Person mit
 * ihrer Tablet-PIN. Nach {@link PIN_MAX_FAILURES} falschen PINs
 * hintereinander endet die Zuteilung des Tablets: Die Führung teilt es neu
 * zu.
 */
export async function unlockTablet(
  db: Db,
  input: { device: PatientDevice; userId: unknown; pin: unknown; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  const { device } = input;
  if (!device.tablet || !device.stationId) {
    throw new ValidationError("Das ist kein UHS-Tablet.");
  }
  if (typeof input.userId !== "string" || !input.userId) {
    throw new ValidationError("Bitte deinen Namen wählen.");
  }
  assertUuid(input.userId);
  const pin = typeof input.pin === "string" ? input.pin : "";
  const stationId = device.stationId;
  const outcome = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ pin_failures: number; user_id: string }>(
      `SELECT pin_failures, user_id FROM patient_devices
        WHERE id = $1 AND revoked_at IS NULL FOR UPDATE`,
      [device.id],
    );
    if (!rows[0]) return "abgemeldet";
    const person = (await peopleOfUhs(tx, stationId)).find(
      (p) => p.userId === input.userId,
    );
    if (!person) {
      throw new ValidationError(
        "Diese Person ist nicht (mehr) in diese UHS eingeteilt.",
      );
    }
    if (!person.pinHash) {
      throw new ValidationError(
        `${person.name} hat noch keine Tablet-PIN. Sie lässt sich unter „Konto“ setzen.`,
      );
    }
    if (pinMatches(pin, person.pinHash)) {
      await tx.query(
        `UPDATE patient_devices
            SET pin_failures = 0, unlocked_until = $2, operator = $3,
                operator_user_id = $4
          WHERE id = $1`,
        [
          device.id,
          new Date(now.getTime() + UHS_LOCK_AFTER_MS),
          person.name,
          person.userId,
        ],
      );
      return "entsperrt";
    }
    const failures = rows[0].pin_failures + 1;
    if (failures < PIN_MAX_FAILURES) {
      await tx.query(
        "UPDATE patient_devices SET pin_failures = $2 WHERE id = $1",
        [device.id, failures],
      );
      return "falsche PIN";
    }
    const label = deviceLabel(device);
    await tx.query(
      `UPDATE patient_devices
          SET pin_failures = 0, unlocked_until = NULL, operator = NULL,
              operator_user_id = NULL
        WHERE id = $1`,
      [device.id],
    );
    await tx.query(
      `UPDATE device_allocations SET ended_at = clock_timestamp(), ended_by = $2
        WHERE user_id = $1 AND ended_at IS NULL`,
      [rows[0].user_id, label],
    );
    await appendLogEntry(tx, {
      frameOperationId: device.frameOperationId,
      kind: "patientengerät-abgemeldet",
      actor: label,
      text: `UHS-Tablet „${device.holderName}“ nach ${failures} falschen PINs nicht mehr zugeteilt`,
    });
    return "abgemeldet";
  });
  if (outcome === "abgemeldet") {
    throw new ValidationError(TABLET_BLOCKED);
  }
  if (outcome === "falsche PIN") throw new ValidationError(WRONG_PIN);
}

export const TABLET_BLOCKED =
  "Zu viele falsche PINs: Das Tablet ist nicht mehr zugeteilt. Die Führung teilt es unter „Einteilung“ neu zu.";

/** Sperrt das UHS-Tablet sofort. */
export async function lockTablet(
  db: Queryable,
  deviceId: string,
): Promise<void> {
  assertUuid(deviceId);
  await db.query(
    `UPDATE patient_devices
        SET unlocked_until = NULL, operator = NULL, operator_user_id = NULL
      WHERE id = $1`,
    [deviceId],
  );
}

/** Hält ein entsperrtes UHS-Tablet entsperrt, wie {@link keepUhsDeviceUnlocked}. */
export async function keepTabletUnlocked(
  db: Queryable,
  deviceId: string,
  now: Date = new Date(),
): Promise<void> {
  assertUuid(deviceId);
  await db.query(
    `UPDATE patient_devices SET unlocked_until = $2
      WHERE id = $1 AND unlocked_until > $3`,
    [deviceId, new Date(now.getTime() + UHS_LOCK_AFTER_MS), now],
  );
}

async function tabletAllocationOf(
  db: Queryable,
  userId: string,
): Promise<{
  frameOperationId: string;
  stationId: string;
  stationName: string;
  username: string;
} | null> {
  const { rows } = await db.query<{
    frame_operation_id: string;
    station_id: string;
    station_name: string;
    username: string;
  }>(
    `SELECT a.frame_operation_id, a.station_id, s.name AS station_name,
            u.username
       FROM device_allocations a
       JOIN frame_operations f ON f.id = a.frame_operation_id
       JOIN stations s ON s.id = a.station_id AND s.kind = 'uhs'
       JOIN users u ON u.id = a.user_id
      WHERE a.user_id = $1 AND a.ended_at IS NULL AND f.status <> 'closed'
        AND u.role = 'funktion' AND u.device_kind = 'uhs'
        AND u.deactivated_at IS NULL`,
    [userId],
  );
  const row = rows[0];
  return row
    ? {
        frameOperationId: row.frame_operation_id,
        stationId: row.station_id,
        stationName: row.station_name,
        username: row.username,
      }
    : null;
}

async function tabletRow(
  db: Queryable,
  userId: string,
  stationId: string,
): Promise<(DeviceRow & { operator_user_id: string | null }) | null> {
  const { rows } = await db.query<
    DeviceRow & { operator_user_id: string | null }
  >(
    `SELECT d.id, d.kind, d.frame_operation_id, d.station_id,
            s.name AS station_name, d.number, d.holder_name, d.operator,
            d.unlocked_until, d.last_used_at, NULL AS vehicle_id,
            NULL AS call_sign, NULL AS incident_id, d.user_id,
            d.operator_user_id
       FROM patient_devices d JOIN stations s ON s.id = d.station_id
      WHERE d.user_id = $1 AND d.station_id = $2 AND d.revoked_at IS NULL`,
    [userId, stationId],
  );
  return rows[0] ?? null;
}

/**
 * Setzt die persönliche Tablet-PIN des Kontos (vier bis acht Ziffern), mit
 * der die Person ein UHS-Tablet ihrer UHS entsperrt.
 */
export async function setDevicePin(
  db: Queryable,
  userId: string,
  pin: unknown,
): Promise<void> {
  assertUuid(userId);
  const valid = requirePin(pin);
  await db.query("UPDATE users SET device_pin_hash = $2 WHERE id = $1", [
    userId,
    hashPin(valid),
  ]);
}

/** Ob das Konto eine Tablet-PIN gesetzt hat. */
export async function hasDevicePin(
  db: Queryable,
  userId: string,
): Promise<boolean> {
  const { rows } = await db.query<{ set: boolean }>(
    "SELECT device_pin_hash IS NOT NULL AS set FROM users WHERE id = $1",
    [userId],
  );
  return rows[0]?.set ?? false;
}
