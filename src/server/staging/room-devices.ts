import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Db, Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockOpenFrameOperation } from "@/server/frame-operations/frame-operations";
import { assertUuid, ValidationError } from "@/server/validation";

/**
 * Raumkonto (Spezifikation 19): Ein QR-Code trägt einen Einmal-Code, mit dem
 * sich genau ein Smartphone für einen Bereitstellungsraum anmeldet. Danach
 * hat das Gerät eine eigene Sitzung – ohne Nutzerzeile und ohne Rolle –, die
 * bis zum Abmelden, zum Abschluss des Rahmeneinsatzes oder nach
 * {@link ROOM_DEVICE_IDLE_LIMIT_MS} ohne Benutzung gilt.
 */

/** So lange gilt ein noch nicht eingelöster Code. */
export const ROOM_CODE_TTL_MS = 30 * 60_000;

/** Die Antwort an ein Gerät, das (nicht mehr) als Raumgerät angemeldet ist. */
export const ROOM_SIGNED_OUT =
  "Dieses Gerät ist nicht als Raumgerät angemeldet. Bitte einen neuen QR-Code holen.";

export const INVALID_ROOM_CODE =
  "Dieser QR-Code ist nicht mehr gültig. Bitte einen neuen holen.";

/**
 * Nach so langer Zeit ohne Benutzung gilt ein Raumgerät als abgemeldet: Ein
 * liegen gelassenes Smartphone bleibt nicht bis zum Abschluss angemeldet.
 * Eine Schicht im Raum benutzt das Gerät öfter.
 */
export const ROOM_DEVICE_IDLE_LIMIT_MS = 12 * 60 * 60_000;

/** Wie oft „zuletzt benutzt“ höchstens geschrieben wird. */
const LAST_USED_WRITE_INTERVAL_MS = 60_000;

/** Ein angemeldetes Raumgerät, wie eine Raum-Action es sieht. */
export interface RoomDevice {
  id: string;
  frameOperationId: string;
  stationId: string;
  roomName: string;
  number: number;
  /** BR-Tablet (Funktionskonto, Spezifikation 24): sein Name. */
  tabletName?: string;
}

/**
 * „BR Nord · Raumgerät 2“ bzw. „BR Nord · BR-Tablet-1“: wer im technischen
 * Protokoll steht.
 */
export const roomDeviceLabel = (device: {
  roomName: string;
  number: number;
  tabletName?: string;
}): string =>
  `${device.roomName} · ${device.tabletName ?? `Raumgerät ${device.number}`}`;

/**
 * Das BR-Tablet (Funktionskonto) `userId` als Raumgerät, solange es einem
 * Bereitstellungsraum eines nicht abgeschlossenen Rahmeneinsatzes zugeteilt
 * ist, sonst null. Es braucht keinen Code: Angemeldet ist es über sein Konto.
 */
export async function roomTabletDevice(
  db: Queryable,
  userId: string,
): Promise<RoomDevice | null> {
  const { rows } = await db.query<{
    frame_operation_id: string;
    station_id: string;
    name: string;
    username: string;
  }>(
    `SELECT a.frame_operation_id, a.station_id, s.name, u.username
       FROM device_allocations a
       JOIN frame_operations f ON f.id = a.frame_operation_id
       JOIN stations s ON s.id = a.station_id
                      AND s.kind = 'bereitstellungsraum'
       JOIN users u ON u.id = a.user_id
      WHERE a.user_id = $1 AND a.ended_at IS NULL AND f.status <> 'closed'
        AND u.role = 'funktion' AND u.device_kind = 'bereitstellungsraum'
        AND u.deactivated_at IS NULL`,
    [userId],
  );
  const row = rows[0];
  return row
    ? {
        id: userId,
        frameOperationId: row.frame_operation_id,
        stationId: row.station_id,
        roomName: row.name,
        number: 0,
        tabletName: row.username,
      }
    : null;
}

/** Nur Hashes liegen in der Datenbank. */
const hash = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

const secret = (): string => randomBytes(32).toString("base64url");

async function lockRoom(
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
  if (station.kind !== "bereitstellungsraum") {
    throw new ValidationError(
      "Raumgeräte gibt es nur für Bereitstellungsräume.",
    );
  }
  return { frameOperationId: station.frame_operation_id, name: station.name };
}

/**
 * Erzeugt einen Einmal-Code für ein Raumgerät; ein noch nicht eingelöster
 * älterer Code desselben Raums verfällt damit. Angemeldete Geräte bleiben.
 */
export async function createRoomCode(
  db: Db,
  input: { stationId: string; actor: string; now?: Date },
): Promise<{ code: string; expiresAt: Date; frameOperationId: string }> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const room = await lockRoom(tx, input.stationId);
    await tx.query(
      `UPDATE room_devices SET revoked_at = $2, revoked_by = $3
        WHERE station_id = $1 AND session_hash IS NULL AND revoked_at IS NULL`,
      [input.stationId, now, input.actor],
    );
    const code = secret();
    const expiresAt = new Date(now.getTime() + ROOM_CODE_TTL_MS);
    await tx.query(
      `INSERT INTO room_devices
         (id, frame_operation_id, station_id, code_hash, code_expires_at,
          created_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        randomUUID(),
        room.frameOperationId,
        input.stationId,
        hash(code),
        expiresAt,
        now,
        input.actor,
      ],
    );
    await appendLogEntry(tx, {
      frameOperationId: room.frameOperationId,
      kind: "raumcode-erzeugt",
      actor: input.actor,
      text: `QR-Code für ein Raumgerät von „${room.name}“ erzeugt`,
    });
    return { code, expiresAt, frameOperationId: room.frameOperationId };
  });
}

/**
 * Löst einen Einmal-Code ein und meldet damit ein Gerät an; liefert das
 * Sitzungs-Token für das Cookie. Ein ungültiger, abgelaufener, schon
 * eingelöster oder ersetzter Code und ein abgeschlossener Rahmeneinsatz
 * ergeben dieselbe Meldung.
 */
export async function redeemRoomCode(
  db: Db,
  input: { code: string; now?: Date },
): Promise<{ token: string; frameOperationId: string }> {
  const now = input.now ?? new Date();
  if (typeof input.code !== "string") {
    throw new ValidationError(INVALID_ROOM_CODE);
  }
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      station_id: string;
      frame_operation_id: string;
      name: string;
    }>(
      `SELECT d.id, d.station_id, d.frame_operation_id, s.name
         FROM room_devices d
         JOIN stations s ON s.id = d.station_id
         JOIN frame_operations f ON f.id = d.frame_operation_id
        WHERE d.code_hash = $1 AND d.session_hash IS NULL
          AND d.revoked_at IS NULL AND d.code_expires_at >= $2
          AND f.status <> 'closed'
        FOR UPDATE OF d`,
      [hash(input.code), now],
    );
    const found = rows[0];
    if (!found) throw new ValidationError(INVALID_ROOM_CODE);
    // Die Nummer zählt je Raum; die Sperre des Rahmeneinsatzes reiht
    // gleichzeitige Anmeldungen hintereinander.
    await lockOpenFrameOperation(tx, found.frame_operation_id);
    const {
      rows: [next],
    } = await tx.query<{ number: number }>(
      `SELECT COALESCE(MAX(number), 0) + 1 AS number FROM room_devices
        WHERE station_id = $1`,
      [found.station_id],
    );
    const token = secret();
    await tx.query(
      `UPDATE room_devices
          SET number = $2, session_hash = $3, signed_in_at = $4, last_used_at = $4
        WHERE id = $1`,
      [found.id, next.number, hash(token), now],
    );
    const label = roomDeviceLabel({
      roomName: found.name,
      number: next.number,
    });
    await appendLogEntry(tx, {
      frameOperationId: found.frame_operation_id,
      kind: "raumgerät-angemeldet",
      actor: label,
      text: `Raumgerät ${next.number} von „${found.name}“ angemeldet`,
    });
    return { token, frameOperationId: found.frame_operation_id };
  });
}

/**
 * Der Name des Raums eines noch einlösbaren Codes, ohne ihn einzulösen; sonst
 * null. Für die Anmeldeseite.
 */
export async function roomOfCode(
  db: Queryable,
  code: string,
  now: Date = new Date(),
): Promise<string | null> {
  if (typeof code !== "string") return null;
  const { rows } = await db.query<{ name: string }>(
    `SELECT s.name
       FROM room_devices d
       JOIN stations s ON s.id = d.station_id
       JOIN frame_operations f ON f.id = d.frame_operation_id
      WHERE d.code_hash = $1 AND d.session_hash IS NULL
        AND d.revoked_at IS NULL AND d.code_expires_at >= $2
        AND f.status <> 'closed'`,
    [hash(code), now],
  );
  return rows[0]?.name ?? null;
}

/**
 * Das angemeldete Raumgerät zum Sitzungs-Token, oder null: unbekannt,
 * abgemeldet, zu lange unbenutzt, der Raum keiner mehr oder der
 * Rahmeneinsatz abgeschlossen.
 */
export async function findRoomDevice(
  db: Queryable,
  token: string,
  now: Date = new Date(),
): Promise<RoomDevice | null> {
  const { rows } = await db.query<{
    id: string;
    frame_operation_id: string;
    station_id: string;
    name: string;
    number: number;
    last_used_at: string | Date;
  }>(
    `SELECT d.id, d.frame_operation_id, d.station_id, s.name, d.number,
            d.last_used_at
       FROM room_devices d
       JOIN stations s ON s.id = d.station_id
       JOIN frame_operations f ON f.id = d.frame_operation_id
      WHERE d.session_hash = $1 AND d.revoked_at IS NULL
        AND s.kind = 'bereitstellungsraum' AND f.status <> 'closed'`,
    [hash(token)],
  );
  const row = rows[0];
  if (!row) return null;
  const idle = now.getTime() - new Date(row.last_used_at).getTime();
  if (idle >= ROOM_DEVICE_IDLE_LIMIT_MS) return null;
  if (idle >= LAST_USED_WRITE_INTERVAL_MS) {
    await db.query("UPDATE room_devices SET last_used_at = $2 WHERE id = $1", [
      row.id,
      now,
    ]);
  }
  return {
    id: row.id,
    frameOperationId: row.frame_operation_id,
    stationId: row.station_id,
    roomName: row.name,
    number: row.number,
  };
}

/**
 * Meldet alle Geräte eines Raums ab und entwertet seinen offenen Code;
 * liefert die `frameOperationId`.
 */
export async function signOutRoomDevices(
  db: Db,
  input: { stationId: string; actor: string },
): Promise<string> {
  return db.transaction(async (tx) => {
    const room = await lockRoom(tx, input.stationId);
    const { rows } = await tx.query<{ session_hash: string | null }>(
      `UPDATE room_devices SET revoked_at = now(), revoked_by = $2
        WHERE station_id = $1 AND revoked_at IS NULL
        RETURNING session_hash`,
      [input.stationId, input.actor],
    );
    const devices = rows.filter((r) => r.session_hash !== null).length;
    await appendLogEntry(tx, {
      frameOperationId: room.frameOperationId,
      kind: "raumgeräte-abgemeldet",
      actor: input.actor,
      text: `Raumgeräte von „${room.name}“ abgemeldet (${devices})`,
    });
    return room.frameOperationId;
  });
}

/** Ein angemeldetes Raumgerät in der Übersicht am Raum. */
export interface RoomDeviceView {
  stationId: string;
  number: number;
  signedInAt: Date;
  lastUsedAt: Date;
}

/**
 * Die angemeldeten und nicht zu lange unbenutzten Raumgeräte eines
 * Rahmeneinsatzes, je Raum nach Nummer.
 */
export async function listRoomDevices(
  db: Queryable,
  frameOperationId: string,
  now: Date = new Date(),
): Promise<RoomDeviceView[]> {
  const { rows } = await db.query<{
    station_id: string;
    number: number;
    signed_in_at: string | Date;
    last_used_at: string | Date;
  }>(
    `SELECT station_id, number, signed_in_at, last_used_at FROM room_devices
      WHERE frame_operation_id = $1 AND session_hash IS NOT NULL
        AND revoked_at IS NULL AND last_used_at > $2
      ORDER BY station_id, number`,
    [frameOperationId, new Date(now.getTime() - ROOM_DEVICE_IDLE_LIMIT_MS)],
  );
  return rows.map((r) => ({
    stationId: r.station_id,
    number: r.number,
    signedInAt: new Date(r.signed_in_at),
    lastUsedAt: new Date(r.last_used_at),
  }));
}
