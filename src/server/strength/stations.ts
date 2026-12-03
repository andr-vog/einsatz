import { randomUUID } from "node:crypto";
import { incidentLabel } from "@/incidents/incident";
import { NO_ROUTE } from "@/journal/entry-route";
import type { SymbolComposition } from "@/map/composition";
import { type Db, isUniqueViolation, type Queryable } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  lockFrameOperation,
  lockOpenFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { appendEntry } from "@/server/journal/journal";
import { symbolName } from "@/server/mapsymbols/map-symbols";
import { assertUuid, ValidationError } from "@/server/validation";
import { STATION_KINDS, type StationKind } from "@/strength/strength";
import { requireStationKind, requireStationName } from "./strength-input";

export interface Station {
  id: string;
  frameOperationId: string;
  name: string;
  kind: StationKind;
  /** Das verknüpfte Kartenzeichen, sonst null. */
  mapSymbolId: string | null;
}

interface StationRow {
  id: string;
  frame_operation_id: string;
  name: string;
  kind: StationKind;
  map_symbol_id: string | null;
}

const toStation = (row: StationRow): Station => ({
  id: row.id,
  frameOperationId: row.frame_operation_id,
  name: row.name,
  kind: row.kind,
  mapSymbolId: row.map_symbol_id,
});

const COLUMNS = "id, frame_operation_id, name, kind, map_symbol_id";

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

/**
 * Verknüpft die Stelle mit einem Kartenzeichen ihres Rahmeneinsatzes oder
 * löst die Verknüpfung (`null`); liefert die `frameOperationId`. Steht nur im
 * technischen Einsatzprotokoll, auch in der Vorbereitung.
 */
export async function linkStationSymbol(
  db: Db,
  input: { stationId: string; mapSymbolId: string | null; actor: string },
): Promise<string> {
  assertUuid(input.stationId);
  if (input.mapSymbolId !== null) assertUuid(input.mapSymbolId);
  return db.transaction(async (tx) => {
    const {
      rows: [found],
    } = await tx.query<{ frame_operation_id: string }>(
      "SELECT frame_operation_id FROM stations WHERE id = $1",
      [input.stationId],
    );
    if (!found) throw new ValidationError("Stelle nicht gefunden.");
    // Erst der Rahmeneinsatz, dann die Stelle – wie überall.
    await lockOpenFrameOperation(tx, found.frame_operation_id);
    const { rows } = await tx.query<StationRow>(
      `SELECT ${COLUMNS} FROM stations WHERE id = $1 FOR NO KEY UPDATE`,
      [input.stationId],
    );
    const station = toStation(rows[0]);
    if (station.mapSymbolId === input.mapSymbolId) {
      return station.frameOperationId;
    }
    if (input.mapSymbolId === null) {
      const before = await compositionOf(
        tx,
        station.frameOperationId,
        station.mapSymbolId,
      );
      await tx.query("UPDATE stations SET map_symbol_id = NULL WHERE id = $1", [
        station.id,
      ]);
      await appendLogEntry(tx, {
        frameOperationId: station.frameOperationId,
        kind: "stelle-verknüpfung-gelöst",
        actor: input.actor,
        text: `Verknüpfung von Stelle „${station.name}“ mit Kartenzeichen „${symbolName(before)}“ gelöst`,
      });
      return station.frameOperationId;
    }
    const symbol = await compositionOf(
      tx,
      station.frameOperationId,
      input.mapSymbolId,
    );
    // Unter der Sperre des Rahmeneinsatzes: Gleichzeitige Verknüpfungen
    // laufen nacheinander; der eindeutige Index ist nur der Rückhalt.
    const { rows: taken } = await tx.query<{ name: string }>(
      "SELECT name FROM stations WHERE map_symbol_id = $1 AND id <> $2",
      [input.mapSymbolId, station.id],
    );
    if (taken[0]) {
      throw new ValidationError(
        `Dieses Kartenzeichen gehört schon zu „${taken[0].name}“.`,
      );
    }
    // Eine Einsatzstelle trägt schon ihren Einsatz und seine Fahrzeuge.
    const { rows: site } = await tx.query<{ number: number }>(
      "SELECT number FROM incidents WHERE map_symbol_id = $1",
      [input.mapSymbolId],
    );
    if (site[0]) {
      throw new ValidationError(
        `Dieses Kartenzeichen ist die Einsatzstelle von ${incidentLabel(site[0].number)}.`,
      );
    }
    await tx.query("UPDATE stations SET map_symbol_id = $2 WHERE id = $1", [
      station.id,
      input.mapSymbolId,
    ]);
    await appendLogEntry(tx, {
      frameOperationId: station.frameOperationId,
      kind: "stelle-verknüpft",
      actor: input.actor,
      text: `Stelle „${station.name}“ mit Kartenzeichen „${symbolName(symbol)}“ verknüpft`,
    });
    return station.frameOperationId;
  });
}

/** Die Komposition eines Kartenzeichens im Rahmeneinsatz, sonst wirft sie. */
async function compositionOf(
  tx: Queryable,
  frameOperationId: string,
  mapSymbolId: string | null,
): Promise<SymbolComposition> {
  const { rows } = await tx.query<{ composition: SymbolComposition }>(
    "SELECT composition FROM map_symbols WHERE id = $1 AND frame_operation_id = $2",
    [mapSymbolId, frameOperationId],
  );
  if (!rows[0]) throw new ValidationError("Kartenzeichen nicht gefunden.");
  return rows[0].composition;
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
