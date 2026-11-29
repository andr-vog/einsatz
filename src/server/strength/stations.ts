import { randomUUID } from "node:crypto";
import { NO_ROUTE } from "@/journal/entry-route";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { appendEntry } from "@/server/journal/journal";
import { assertUuid, ValidationError } from "@/server/validation";
import { requireStationName } from "./strength-input";

export interface Station {
  id: string;
  operationId: string;
  name: string;
}

interface StationRow {
  id: string;
  frame_operation_id: string;
  name: string;
}

const toStation = (row: StationRow): Station => ({
  id: row.id,
  operationId: row.frame_operation_id,
  name: row.name,
});

const COLUMNS = "id, frame_operation_id, name";

// Der ETB-Eintrag wird vor der Stelle geschrieben: so sperrt appendEntry die
// Einsatz-Zeile (FOR UPDATE), bevor der Fremdschlüssel sie per FOR KEY SHARE
// belegt – andersherum verklemmt sich paralleles Anlegen.

export async function createStation(
  db: Db,
  input: { operationId: string; name: string; author: string },
): Promise<Station> {
  const name = requireStationName(input.name);
  return db.transaction(async (tx) => {
    await appendEntry(tx, {
      operationId: input.operationId,
      text: `Stelle angelegt: ${name}`,
      type: "stelle-angelegt",
      author: input.author,
      route: NO_ROUTE,
    });
    const { rows } = await rejectingDuplicateName(() =>
      tx.query<StationRow>(
        `INSERT INTO stations (id, frame_operation_id, name)
         VALUES ($1, $2, $3)
         RETURNING ${COLUMNS}`,
        [randomUUID(), input.operationId, name],
      ),
    );
    return toStation(rows[0]);
  });
}

/** Benennt die Stelle um; liefert die `operationId` ihres Gesamteinsatzes. */
export async function renameStation(
  db: Db,
  input: { stationId: string; name: string; author: string },
): Promise<string> {
  assertUuid(input.stationId);
  const name = requireStationName(input.name);
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<StationRow>(
      // NO KEY: eine parallele Stärkemeldung belegt die Stelle per FOR KEY
      // SHARE (Fremdschlüssel), nachdem sie die Einsatz-Zeile gesperrt hat.
      `SELECT ${COLUMNS} FROM stations WHERE id = $1 FOR NO KEY UPDATE`,
      [input.stationId],
    );
    if (!rows[0]) throw new ValidationError("Stelle nicht gefunden.");
    const station = toStation(rows[0]);
    if (station.name === name) return station.operationId;
    await appendEntry(tx, {
      operationId: station.operationId,
      text: `Stelle umbenannt: ${station.name} → ${name}`,
      type: "stelle-umbenannt",
      author: input.author,
      route: NO_ROUTE,
    });
    await rejectingDuplicateName(() =>
      tx.query(
        "UPDATE stations SET name = $2, named_at = now() WHERE id = $1",
        [station.id, name],
      ),
    );
    return station.operationId;
  });
}

export async function listStations(
  db: Queryable,
  operationId: string,
): Promise<Station[]> {
  const { rows } = await db.query<StationRow>(
    `SELECT ${COLUMNS} FROM stations WHERE frame_operation_id = $1 ORDER BY created_at ASC`,
    [operationId],
  );
  return rows.map(toStation);
}

/** Übersetzt den Verstoß gegen den eindeutigen Namen (stations_operation_name_idx). */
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
