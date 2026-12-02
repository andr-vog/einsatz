import { randomUUID } from "node:crypto";
import { NO_ROUTE } from "@/journal/entry-route";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { lockFrameOperation } from "@/server/frame-operations/frame-operations";
import { appendEntry } from "@/server/journal/journal";
import { assertUuid, ValidationError } from "@/server/validation";
import { STATION_KINDS, type StationKind } from "@/strength/strength";
import { requireStationKind, requireStationName } from "./strength-input";

export interface Station {
  id: string;
  frameOperationId: string;
  name: string;
  kind: StationKind;
}

interface StationRow {
  id: string;
  frame_operation_id: string;
  name: string;
  kind: StationKind;
}

const toStation = (row: StationRow): Station => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  name: row.name,
  kind: row.kind,
});

const COLUMNS = "id, frame_operation_id, name, kind";

// Die Rahmeneinsatz-Zeile wird vor der Stelle gesperrt (FOR UPDATE), bevor der
// Fremdschlüssel sie per FOR KEY SHARE belegt – andersherum verklemmt sich
// paralleles Anlegen. Das gilt auch in der Vorbereitung, die keinen
// ETB-Eintrag schreibt.

/**
 * Legt eine Stelle an. Steht im ETB („Stelle angelegt: …“), in der
 * Vorbereitung stattdessen im technischen Einsatzprotokoll.
 */
export async function createStation(
  db: Db,
  input: {
    frameOperationId: string;
    name: string;
    /** Ohne Angabe eine allgemeine Stelle. */
    kind?: StationKind;
    author: string;
  },
): Promise<Station> {
  assertUuid(input.frameOperationId);
  const name = requireStationName(input.name);
  const kind = requireStationKind(input.kind);
  // „BR Nord (Bereitstellungsraum)“; eine allgemeine Stelle ohne Zusatz.
  const described =
    kind === "stelle" ? name : `${name} (${STATION_KINDS[kind]})`;
  return db.transaction(async (tx) => {
    if ((await lockFrameOperation(tx, input.frameOperationId)) === "planned") {
      await appendLogEntry(tx, {
        frameOperationId: input.frameOperationId,
        kind: "stelle-angelegt",
        actor: input.author,
        text: `Stelle „${described}“ angelegt`,
      });
    } else {
      await appendEntry(tx, {
        frameOperationId: input.frameOperationId,
        text: `Stelle angelegt: ${described}`,
        type: "stelle-angelegt",
        author: input.author,
        route: NO_ROUTE,
      });
    }
    const { rows } = await rejectingDuplicateName(() =>
      tx.query<StationRow>(
        `INSERT INTO stations (id, frame_operation_id, name, kind)
         VALUES ($1, $2, $3, $4)
         RETURNING ${COLUMNS}`,
        [randomUUID(), input.frameOperationId, name, kind],
      ),
    );
    return toStation(rows[0]);
  });
}

/**
 * Benennt die Stelle um; liefert die `frameOperationId` ihres Rahmeneinsatzes.
 * Steht im ETB, in der Vorbereitung stattdessen im technischen Protokoll.
 */
export async function renameStation(
  db: Db,
  input: { stationId: string; name: string; author: string },
): Promise<string> {
  assertUuid(input.stationId);
  const name = requireStationName(input.name);
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<StationRow>(
      // NO KEY: eine parallele Stärkemeldung belegt die Stelle per FOR KEY
      // SHARE (Fremdschlüssel), nachdem sie die Rahmeneinsatz-Zeile gesperrt hat.
      `SELECT ${COLUMNS} FROM stations WHERE id = $1 FOR NO KEY UPDATE`,
      [input.stationId],
    );
    if (!rows[0]) throw new ValidationError("Stelle nicht gefunden.");
    const station = toStation(rows[0]);
    if (station.name === name) return station.frameOperationId;
    // Wie appendEntry: die Rahmeneinsatz-Zeile, auch ohne ETB-Eintrag.
    if (
      (await lockFrameOperation(tx, station.frameOperationId)) === "planned"
    ) {
      await appendLogEntry(tx, {
        frameOperationId: station.frameOperationId,
        kind: "stelle-umbenannt",
        actor: input.author,
        text: `Stelle „${station.name}“ umbenannt in „${name}“`,
      });
    } else {
      await appendEntry(tx, {
        frameOperationId: station.frameOperationId,
        text: `Stelle umbenannt: ${station.name} → ${name}`,
        type: "stelle-umbenannt",
        author: input.author,
        route: NO_ROUTE,
      });
    }
    await rejectingDuplicateName(() =>
      tx.query(
        "UPDATE stations SET name = $2, named_at = now() WHERE id = $1",
        [station.id, name],
      ),
    );
    return station.frameOperationId;
  });
}

export async function listStations(
  db: Queryable,
  frameOperationId: string,
): Promise<Station[]> {
  const { rows } = await db.query<StationRow>(
    `SELECT ${COLUMNS} FROM stations WHERE frame_operation_id = $1 ORDER BY created_at ASC`,
    [frameOperationId],
  );
  return rows.map(toStation);
}

/** Übersetzt den Verstoß gegen den eindeutigen Namen (stations_frame_operation_name_idx). */
async function rejectingDuplicateName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ValidationError("Eine Stelle mit diesem Namen gibt es schon.");
    }
    throw err;
  }
}
