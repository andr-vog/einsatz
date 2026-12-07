import type { Queryable } from "@/server/db/db";

/**
 * Raumansicht eines Bereitstellungsraums (Spezifikation 19) auf einem
 * BR-Tablet (Spezifikation 24): ein Funktionskonto, das die Führung unter
 * „Einteilung“ einem Bereitstellungsraum zuteilt. QR-Codes, mit denen sich
 * ein Smartphone ohne Konto als Raumgerät anmeldet, gibt es nicht mehr.
 */

/** Die Antwort an ein Gerät, das (nicht mehr) als BR-Tablet zugeteilt ist. */
export const ROOM_SIGNED_OUT =
  "Kein Zugang zur Raumansicht. Ein BR-Tablet teilt die Führung unter „Einteilung“ einem Bereitstellungsraum zu.";

/** Das BR-Tablet, wie eine Raum-Action es sieht. */
export interface RoomDevice {
  /** Die Konto-Id des BR-Tablets. */
  id: string;
  frameOperationId: string;
  stationId: string;
  roomName: string;
  /** Der Name des BR-Tablets. */
  tabletName: string;
}

/** „BR Nord · BR-Tablet-1“: wer im technischen Protokoll steht. */
export const roomDeviceLabel = (device: {
  roomName: string;
  tabletName: string;
}): string => `${device.roomName} · ${device.tabletName}`;

/**
 * Das BR-Tablet (Funktionskonto) `userId`, solange es einem
 * Bereitstellungsraum eines nicht abgeschlossenen Rahmeneinsatzes zugeteilt
 * ist, sonst null.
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
        tabletName: row.username,
      }
    : null;
}
