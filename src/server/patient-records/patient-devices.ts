import {
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import {
  INVALID_PATIENT_CODE,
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
 * Entscheidung 3 und Voraussetzung 5), nach dem Muster des Raumkontos: Ein
 * QR-Code trägt einen Einmal-Code, mit dem sich genau ein Gerät anmeldet.
 * Danach hat es eine eigene Sitzung ohne Nutzerzeile und ohne Rolle, die bis
 * zum Abmelden, zum Abschluss des Rahmeneinsatzes oder nach
 * {@link PATIENT_DEVICE_IDLE_LIMIT_MS} ohne Benutzung gilt.
 *
 * - Ein **UHS-Gerät** (Tablet der UHS) sieht die Protokolle seiner UHS. Es
 *   hat eine Bildschirmsperre mit PIN, die nach {@link UHS_LOCK_AFTER_MS}
 *   ohne Bedienung greift; wer entsperrt, nennt seinen Namen, und unter ihm
 *   steht jeder Eintrag bis zur nächsten Sperre.
 * - Ein **Helfergerät** sieht nur die eigenen Protokolle. Seit
 *   Spezifikation 24 gibt es dafür keinen QR-Code mehr: Wer mit seinem Konto
 *   auf ein Fahrzeug oder einen Trupp eingeteilt ist, bekommt je Fahrzeug ein
 *   Helfergerät an seinem Konto ({@link accountPatientDevice}); es gilt, so
 *   lange die Einteilung besteht. Ist das Fahrzeug einem Einsatz zugewiesen,
 *   gehören neue Protokolle zu diesem Einsatz; andere Einsätze sieht es nicht.
 */

export type PatientDeviceKind = "uhs" | "helfer";

/** So lange gilt ein noch nicht eingelöster Code. */
export const PATIENT_CODE_TTL_MS = 30 * 60_000;

/** Nach so langer Zeit ohne Benutzung gilt ein Gerät als abgemeldet. */
export const PATIENT_DEVICE_IDLE_LIMIT_MS = 12 * 60 * 60_000;

/** Nach so vielen falschen PINs hintereinander ist das UHS-Gerät abgemeldet. */
export const PIN_MAX_FAILURES = 5;

export {
  INVALID_PATIENT_CODE,
  PATIENT_DEVICE_SIGNED_OUT,
  UHS_DEVICE_LOCKED,
  UHS_LOCK_AFTER_MS,
};

const WRONG_PIN = "Die PIN stimmt nicht.";

/** Wie oft „zuletzt benutzt“ höchstens geschrieben wird. */
const LAST_USED_WRITE_INTERVAL_MS = 60_000;

const NAME_MAX = 80;

/** Ein angemeldetes Gerät, wie eine Action oder Seite es sieht. */
export interface PatientDevice {
  id: string;
  kind: PatientDeviceKind;
  frameOperationId: string;
  /** UHS-Gerät: seine UHS; Helfergerät: die UHS, die den Code ausgab, sonst null. */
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
  // Über das Konto in der UHS: „UHS 1 · Lea Lang (STM)“.
  if (device.kind === "uhs" && device.viaAccount) {
    return `${device.stationName} · ${device.holderName}`;
  }
  if (device.kind === "uhs")
    return `${device.stationName} · ${deviceName(device)}`;
  // Über das Konto: „Vico Vogelgesang (STM) · RTW 1/83-1“.
  if (device.viaAccount) {
    return `${device.holderName} · ${device.vehicle?.callSign}`;
  }
  return helperLabel(
    device.number,
    device.holderName,
    device.vehicle?.callSign,
  );
}

const helperLabel = (
  number: number,
  holderName: string | null,
  callSign: string | null | undefined,
) =>
  [`Helfer ${number}`, holderName, callSign]
    .filter((part) => part !== null && part !== undefined)
    .join(" · ");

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

function requireName(value: unknown, what: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ValidationError(`${what} fehlt.`);
  }
  const name = value.trim();
  if (name.length > NAME_MAX) {
    throw new ValidationError(`${what} ist länger als ${NAME_MAX} Zeichen.`);
  }
  return name;
}

async function lockUhs(
  tx: Queryable,
  stationId: string,
): Promise<{ frameOperationId: string; name: string }> {
  assertUuid(stationId);
  const { rows } = await tx.query<{
    frame_operation_id: string;
    name: string;
    kind: string;
  }>("SELECT frame_operation_id, name, kind FROM stations WHERE id = $1", [
    stationId,
  ]);
  const station = rows[0];
  if (!station) throw new ValidationError("Stelle nicht gefunden.");
  await lockOpenFrameOperation(tx, station.frame_operation_id);
  if (station.kind !== "uhs") {
    throw new ValidationError("UHS-Geräte gibt es nur für eine UHS.");
  }
  return { frameOperationId: station.frame_operation_id, name: station.name };
}

async function insertCode(
  tx: Queryable,
  input: {
    frameOperationId: string;
    kind: PatientDeviceKind;
    stationId: string | null;
    vehicleId?: string | null;
    actor: string;
    now: Date;
  },
): Promise<{ code: string; expiresAt: Date }> {
  const code = secret();
  const expiresAt = new Date(input.now.getTime() + PATIENT_CODE_TTL_MS);
  await tx.query(
    `INSERT INTO patient_devices
       (id, frame_operation_id, kind, station_id, code_hash, code_expires_at,
        created_at, created_by, frame_operation_vehicle_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      randomUUID(),
      input.frameOperationId,
      input.kind,
      input.stationId,
      hash(code),
      expiresAt,
      input.now,
      input.actor,
      input.vehicleId ?? null,
    ],
  );
  return { code, expiresAt };
}

/**
 * Erzeugt einen Einmal-Code für ein UHS-Gerät; ein noch nicht eingelöster
 * älterer Code derselben UHS verfällt damit. Angemeldete Geräte bleiben.
 */
export async function createUhsCode(
  db: Db,
  input: { stationId: string; actor: string; now?: Date },
): Promise<{ code: string; expiresAt: Date; frameOperationId: string }> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const uhs = await lockUhs(tx, input.stationId);
    await tx.query(
      `UPDATE patient_devices SET revoked_at = $2, revoked_by = $3
        WHERE station_id = $1 AND kind = 'uhs' AND session_hash IS NULL
          AND revoked_at IS NULL`,
      [input.stationId, now, input.actor],
    );
    const created = await insertCode(tx, {
      frameOperationId: uhs.frameOperationId,
      kind: "uhs",
      stationId: input.stationId,
      actor: input.actor,
      now,
    });
    await appendLogEntry(tx, {
      frameOperationId: uhs.frameOperationId,
      kind: "uhs-code-erzeugt",
      actor: input.actor,
      text: `QR-Code für ein UHS-Gerät von „${uhs.name}“ erzeugt`,
    });
    return { ...created, frameOperationId: uhs.frameOperationId };
  });
}

/** Was die Anmeldeseite über einen noch einlösbaren Code zeigt. */
export interface PatientCodeInfo {
  kind: PatientDeviceKind;
  /** UHS-Gerät: der Name der UHS. */
  stationName: string | null;
  /** Helfergerät: der Funkrufname des Fahrzeugs, dem der Helfer zugeteilt ist. */
  vehicleCallSign: string | null;
  frameOperationName: string;
}

/**
 * Art und UHS eines noch einlösbaren Codes, ohne ihn einzulösen; sonst null.
 */
export async function patientCodeInfo(
  db: Queryable,
  code: string,
  now: Date = new Date(),
): Promise<PatientCodeInfo | null> {
  if (typeof code !== "string") return null;
  const { rows } = await db.query<{
    kind: PatientDeviceKind;
    station_name: string | null;
    call_sign: string | null;
    frame_operation_name: string;
  }>(
    `SELECT d.kind, s.name AS station_name, v.call_sign,
            f.name AS frame_operation_name
       FROM patient_devices d
       LEFT JOIN stations s ON s.id = d.station_id
       LEFT JOIN frame_operation_vehicles v
         ON v.id = d.frame_operation_vehicle_id
       JOIN frame_operations f ON f.id = d.frame_operation_id
      WHERE d.code_hash = $1 AND d.session_hash IS NULL AND d.kind = 'uhs'
        AND d.revoked_at IS NULL AND d.code_expires_at >= $2
        AND f.status <> 'closed'`,
    [hash(code), now],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    kind: row.kind,
    stationName: row.kind === "uhs" ? row.station_name : null,
    vehicleCallSign: row.call_sign,
    frameOperationName: row.frame_operation_name,
  };
}

/**
 * Löst einen Einmal-Code ein und meldet damit ein Gerät an; liefert das
 * Sitzungs-Token für das Cookie. Ein UHS-Gerät legt dabei seine PIN fest und
 * beginnt gesperrt, ein Helfergerät nennt den Namen des Helfers. Ein
 * ungültiger, abgelaufener, schon eingelöster oder ersetzter Code und ein
 * abgeschlossener Rahmeneinsatz ergeben dieselbe Meldung.
 */
export async function redeemPatientCode(
  db: Db,
  input: { code: string; pin?: unknown; holderName?: unknown; now?: Date },
): Promise<{ token: string; frameOperationId: string }> {
  const now = input.now ?? new Date();
  if (typeof input.code !== "string") {
    throw new ValidationError(INVALID_PATIENT_CODE);
  }
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      kind: PatientDeviceKind;
      station_id: string | null;
      station_name: string | null;
      call_sign: string | null;
      frame_operation_id: string;
    }>(
      `SELECT d.id, d.kind, d.station_id, s.name AS station_name,
              v.call_sign, d.frame_operation_id
         FROM patient_devices d
         LEFT JOIN stations s ON s.id = d.station_id
         LEFT JOIN frame_operation_vehicles v
           ON v.id = d.frame_operation_vehicle_id
         JOIN frame_operations f ON f.id = d.frame_operation_id
        WHERE d.code_hash = $1 AND d.session_hash IS NULL AND d.kind = 'uhs'
          AND d.revoked_at IS NULL AND d.code_expires_at >= $2
          AND f.status <> 'closed'
        FOR UPDATE OF d`,
      [hash(input.code), now],
    );
    const found = rows[0];
    if (!found) throw new ValidationError(INVALID_PATIENT_CODE);
    const pin = found.kind === "uhs" ? requirePin(input.pin) : null;
    const holderName =
      found.kind === "helfer"
        ? requireName(input.holderName, "Der Name des Helfers")
        : null;
    // Die Nummer zählt je UHS bzw. je Rahmeneinsatz; die Sperre des
    // Rahmeneinsatzes reiht gleichzeitige Anmeldungen hintereinander.
    await lockOpenFrameOperation(tx, found.frame_operation_id);
    const {
      rows: [next],
    } = await tx.query<{ number: number }>(
      found.kind === "uhs"
        ? `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM patient_devices
            WHERE kind = 'uhs' AND station_id = $1`
        : `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM patient_devices
            WHERE kind = 'helfer' AND frame_operation_id = $1`,
      [found.kind === "uhs" ? found.station_id : found.frame_operation_id],
    );
    const token = secret();
    await tx.query(
      `UPDATE patient_devices
          SET number = $2, session_hash = $3, signed_in_at = $4,
              last_used_at = $4, pin_hash = $5, holder_name = $6
        WHERE id = $1`,
      [
        found.id,
        next.number,
        hash(token),
        now,
        pin === null ? null : hashPin(pin),
        holderName,
      ],
    );
    const label =
      found.kind === "uhs"
        ? `${found.station_name} · UHS-Gerät ${next.number}`
        : helperLabel(next.number, holderName, found.call_sign);
    await appendLogEntry(tx, {
      frameOperationId: found.frame_operation_id,
      kind: "patientengerät-angemeldet",
      actor: label,
      text:
        found.kind === "uhs"
          ? `UHS-Gerät ${next.number} von „${found.station_name}“ angemeldet`
          : `Helfergerät ${next.number} (${holderName}${
              found.call_sign ? `, ${found.call_sign}` : ""
            }) angemeldet`,
    });
    return { token, frameOperationId: found.frame_operation_id };
  });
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

const toDevice = (row: DeviceRow, now: Date): PatientDevice => ({
  id: row.id,
  kind: row.kind,
  frameOperationId: row.frame_operation_id,
  stationId: row.station_id,
  stationName: row.station_name,
  number: row.number,
  holderName: row.holder_name,
  // Ein Gerät am Konto hat keine Sperre: Es ist das Handy der Person.
  locked:
    row.kind === "uhs" &&
    row.user_id === null &&
    (row.unlocked_until === null ||
      new Date(row.unlocked_until).getTime() <= now.getTime()),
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
 * Das angemeldete Gerät zum Sitzungs-Token, oder null: unbekannt, abgemeldet,
 * zu lange unbenutzt, die UHS keine mehr oder der Rahmeneinsatz
 * abgeschlossen. Ein gesperrtes UHS-Gerät kommt mit `locked` zurück. Hält
 * „zuletzt benutzt“ fest, wenn der Aufruf eine Bedienung ist (`use`); die
 * Live-Verbindung und das automatische Neuladen sind keine, sonst gälte ein
 * offenes Gerät nie als unbenutzt.
 */
export async function findPatientDevice(
  db: Queryable,
  token: string,
  now: Date = new Date(),
  { use = true }: { use?: boolean } = {},
): Promise<PatientDevice | null> {
  if (typeof token !== "string") return null;
  const { rows } = await db.query<DeviceRow>(
    `SELECT d.id, d.kind, d.frame_operation_id, d.station_id,
            s.name AS station_name, d.number, d.holder_name, d.operator,
            d.unlocked_until, d.last_used_at,
            d.frame_operation_vehicle_id AS vehicle_id, v.call_sign,
            v.incident_id, d.user_id
       FROM patient_devices d
       LEFT JOIN stations s ON s.id = d.station_id
       LEFT JOIN frame_operation_vehicles v
         ON v.id = d.frame_operation_vehicle_id
       JOIN frame_operations f ON f.id = d.frame_operation_id
      WHERE d.session_hash = $1 AND d.revoked_at IS NULL AND d.user_id IS NULL
        AND d.kind = 'uhs' AND s.kind = 'uhs' AND f.status <> 'closed'`,
    [hash(token)],
  );
  const row = rows[0];
  if (!row) return null;
  const idle = now.getTime() - new Date(row.last_used_at).getTime();
  if (idle >= PATIENT_DEVICE_IDLE_LIMIT_MS) return null;
  if (use && idle >= LAST_USED_WRITE_INTERVAL_MS) {
    await db.query(
      "UPDATE patient_devices SET last_used_at = $2 WHERE id = $1",
      [row.id, now],
    );
  }
  return toDevice(row, now);
}

/**
 * Entsperrt ein UHS-Gerät mit seiner PIN; wer entsperrt, nennt seinen Namen.
 * Nach {@link PIN_MAX_FAILURES} falschen PINs hintereinander ist das Gerät
 * abgemeldet.
 */
export async function unlockUhsDevice(
  db: Db,
  input: { deviceId: string; pin: unknown; operator: unknown; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  assertUuid(input.deviceId);
  const operator = requireName(input.operator, "Der Name");
  const pin = typeof input.pin === "string" ? input.pin : "";
  const outcome = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      pin_hash: string | null;
      pin_failures: number;
      frame_operation_id: string;
      number: number;
      station_name: string;
    }>(
      `SELECT d.pin_hash, d.pin_failures, d.frame_operation_id, d.number,
              s.name AS station_name
         FROM patient_devices d JOIN stations s ON s.id = d.station_id
        WHERE d.id = $1 AND d.kind = 'uhs' AND d.revoked_at IS NULL
          AND d.session_hash IS NOT NULL
        FOR UPDATE OF d`,
      [input.deviceId],
    );
    const device = rows[0];
    if (!device?.pin_hash) return "abgemeldet";
    if (pinMatches(pin, device.pin_hash)) {
      await tx.query(
        `UPDATE patient_devices
            SET pin_failures = 0, unlocked_until = $2, operator = $3
          WHERE id = $1`,
        [input.deviceId, new Date(now.getTime() + UHS_LOCK_AFTER_MS), operator],
      );
      return "entsperrt";
    }
    const failures = device.pin_failures + 1;
    if (failures < PIN_MAX_FAILURES) {
      await tx.query(
        "UPDATE patient_devices SET pin_failures = $2 WHERE id = $1",
        [input.deviceId, failures],
      );
      return "falsche PIN";
    }
    const label = `${device.station_name} · UHS-Gerät ${device.number}`;
    await tx.query(
      `UPDATE patient_devices
          SET pin_failures = $2, revoked_at = $3, revoked_by = $4,
              unlocked_until = NULL, operator = NULL
        WHERE id = $1`,
      [input.deviceId, failures, now, label],
    );
    await appendLogEntry(tx, {
      frameOperationId: device.frame_operation_id,
      kind: "patientengerät-abgemeldet",
      actor: label,
      text: `UHS-Gerät ${device.number} von „${device.station_name}“ nach ${failures} falschen PINs abgemeldet`,
    });
    return "abgemeldet";
  });
  if (outcome === "abgemeldet") {
    throw new ValidationError(PATIENT_DEVICE_SIGNED_OUT);
  }
  if (outcome === "falsche PIN") throw new ValidationError(WRONG_PIN);
}

/**
 * Hält ein entsperrtes UHS-Gerät entsperrt: Jede Bedienung schiebt die
 * Sperre um {@link UHS_LOCK_AFTER_MS} hinaus. Ein gesperrtes bleibt gesperrt.
 */
export async function keepUhsDeviceUnlocked(
  db: Queryable,
  deviceId: string,
  now: Date = new Date(),
): Promise<void> {
  assertUuid(deviceId);
  await db.query(
    `UPDATE patient_devices SET unlocked_until = $2
      WHERE id = $1 AND kind = 'uhs' AND unlocked_until > $3`,
    [deviceId, new Date(now.getTime() + UHS_LOCK_AFTER_MS), now],
  );
}

/** Sperrt ein UHS-Gerät sofort, etwa wenn es aus der Hand gegeben wird. */
export async function lockUhsDevice(
  db: Queryable,
  deviceId: string,
): Promise<void> {
  assertUuid(deviceId);
  await db.query(
    `UPDATE patient_devices SET unlocked_until = NULL, operator = NULL
      WHERE id = $1 AND kind = 'uhs'`,
    [deviceId],
  );
}

/**
 * Meldet alle UHS-Geräte einer UHS ab und entwertet ihren offenen Code;
 * liefert die `frameOperationId`.
 */
export async function signOutUhsDevices(
  db: Db,
  input: { stationId: string; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const uhs = await lockUhs(tx, input.stationId);
    const { rows } = await tx.query<{ session_hash: string | null }>(
      `UPDATE patient_devices SET revoked_at = now(), revoked_by = $2,
              unlocked_until = NULL, operator = NULL
        WHERE station_id = $1 AND kind = 'uhs' AND revoked_at IS NULL
          AND user_id IS NULL
        RETURNING session_hash`,
      [input.stationId, input.actor],
    );
    const devices = rows.filter((r) => r.session_hash !== null).length;
    await appendLogEntry(tx, {
      frameOperationId: uhs.frameOperationId,
      kind: "patientengerät-abgemeldet",
      actor: input.actor,
      text: `UHS-Geräte von „${uhs.name}“ abgemeldet (${devices})`,
    });
    return uhs.frameOperationId;
  });
}

/**
 * Meldet ein Gerät ab: ein Helfergerät durch die Führung oder ein Gerät sich
 * selbst. `frameOperationId` muss der des Geräts sein.
 */
export async function signOutPatientDevice(
  db: Db,
  input: { deviceId: string; frameOperationId: string; actor: string },
): Promise<void> {
  assertUuid(input.deviceId);
  assertUuid(input.frameOperationId);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, input.frameOperationId);
    const { rows } = await tx.query<{
      kind: PatientDeviceKind;
      number: number;
      holder_name: string | null;
      station_name: string | null;
    }>(
      `SELECT d.kind, d.number, d.holder_name, s.name AS station_name
         FROM patient_devices d LEFT JOIN stations s ON s.id = d.station_id
        WHERE d.id = $1 AND d.frame_operation_id = $2
          AND d.session_hash IS NOT NULL AND d.revoked_at IS NULL
          -- Den Zugriff über das Konto regelt die Einteilung.
          AND d.user_id IS NULL
        FOR UPDATE OF d`,
      [input.deviceId, input.frameOperationId],
    );
    const device = rows[0];
    if (!device) throw new ValidationError("Gerät nicht gefunden.");
    await tx.query(
      `UPDATE patient_devices
          SET revoked_at = now(), revoked_by = $2, unlocked_until = NULL,
              operator = NULL
        WHERE id = $1`,
      [input.deviceId, input.actor],
    );
    await appendLogEntry(tx, {
      frameOperationId: input.frameOperationId,
      kind: "patientengerät-abgemeldet",
      actor: input.actor,
      text:
        device.kind === "uhs"
          ? `UHS-Gerät ${device.number} von „${device.station_name}“ abgemeldet`
          : `Helfergerät ${device.number} (${device.holder_name}) abgemeldet`,
    });
  });
}

/** Ein angemeldetes Gerät in der Übersicht der Führung. */
export interface PatientDeviceView {
  id: string;
  kind: PatientDeviceKind;
  stationId: string | null;
  number: number;
  holderName: string | null;
  /** Helfergerät: der Funkrufname seines Fahrzeugs. */
  vehicleCallSign: string | null;
  signedInAt: Date;
  lastUsedAt: Date;
}

/**
 * Die angemeldeten und nicht zu lange unbenutzten Geräte eines
 * Rahmeneinsatzes: UHS-Geräte je UHS, dann Helfergeräte, je nach Nummer.
 */
export async function listPatientDevices(
  db: Queryable,
  frameOperationId: string,
  now: Date = new Date(),
): Promise<PatientDeviceView[]> {
  assertUuid(frameOperationId);
  const { rows } = await db.query<{
    id: string;
    kind: PatientDeviceKind;
    station_id: string | null;
    number: number;
    holder_name: string | null;
    call_sign: string | null;
    signed_in_at: Date | string;
    last_used_at: Date | string;
  }>(
    `SELECT d.id, d.kind, d.station_id, d.number, d.holder_name, v.call_sign,
            d.signed_in_at, d.last_used_at
       FROM patient_devices d
       LEFT JOIN frame_operation_vehicles v
         ON v.id = d.frame_operation_vehicle_id
      WHERE d.frame_operation_id = $1 AND d.session_hash IS NOT NULL
        AND d.user_id IS NULL AND d.revoked_at IS NULL AND d.last_used_at > $2
      ORDER BY d.kind DESC, d.station_id, d.number`,
    [frameOperationId, new Date(now.getTime() - PATIENT_DEVICE_IDLE_LIMIT_MS)],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    stationId: r.station_id,
    number: r.number,
    holderName: r.holder_name,
    vehicleCallSign: r.call_sign,
    signedInAt: new Date(r.signed_in_at),
    lastUsedAt: new Date(r.last_used_at),
  }));
}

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
  if (existing) return withRole(toDevice(existing, now), assignment);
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
  return created ? withRole(toDevice(created, now), assignment) : null;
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
