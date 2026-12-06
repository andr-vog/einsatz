import { randomUUID } from "node:crypto";
import type { ProtocolKind } from "@/patient-records/field-catalog";
import type { Queryable } from "@/server/db/db";
import { activeUhsSection } from "@/server/uhs/uhs-sections";
import { assertUuid, ValidationError } from "@/server/validation";
import { deviceActor, type PatientDevice } from "./patient-devices";
import { NOT_WRITABLE, type PatientContext, RECORD_NOT_FOUND } from "./records";

/**
 * Belegung der UHS-Bereiche (Spezifikation 22): Ein offenes Protokoll, das
 * eine UHS führt, liegt in einem ihrer Bereiche oder noch in keinem
 * („Eingang“). Das ergibt sich beim Lesen aus Versorgungskette und Belegung:
 * Eine Belegung zählt nur, solange dieselbe UHS das Protokoll führt und es
 * offen ist; so endet sie mit Übergabe oder Abschluss von selbst, ohne dass
 * diese davon wissen müssen. Verlegen darf nur ein UHS-Gerät der UHS, die
 * das Protokoll führt. Verlegungen stehen nicht im ETB (Entscheidung 8).
 */

/** Ein Patient auf der Belegungstafel: nur Nummer, Art und Zeiten (Entscheidung 4). */
export interface BoardRecord {
  id: string;
  number: number;
  kind: ProtocolKind;
  /** Seit wann die UHS das Protokoll führt. */
  inUhsSince: Date;
  /** Seit wann es im Bereich liegt; im Eingang null. */
  inSectionSince: Date | null;
  /** Der Bereich, im Eingang null. */
  sectionId: string | null;
}

interface BoardRow {
  id: string;
  number: number;
  kind: ProtocolKind;
  station_id: string;
  holder_since: Date | string;
  section_id: string | null;
  placed_since: Date | string | null;
}

/**
 * Die offenen Protokolle, die UHS des Rahmeneinsatzes gerade führen, mit
 * ihrem Bereich. Die Belegung muss nach der Übernahme durch diese UHS
 * begonnen haben, sonst ist es eine alte aus einem früheren Aufenthalt.
 */
async function boardRows(
  pdb: Queryable,
  frameOperationId: string,
  stationId: string | null,
): Promise<BoardRow[]> {
  assertUuid(frameOperationId);
  if (stationId !== null) assertUuid(stationId);
  const { rows } = await pdb.query<BoardRow>(
    `SELECT r.id, r.number, r.kind, h.station_id, h.since AS holder_since,
            p.section_id, p.since AS placed_since
       FROM patient.records r
       JOIN patient.record_holders h
         ON h.record_id = r.id AND h.until IS NULL AND h.station_id IS NOT NULL
       LEFT JOIN patient.record_placements p
         ON p.record_id = r.id AND p.until IS NULL
        AND p.station_id = h.station_id AND p.since >= h.since
      WHERE r.frame_operation_id = $1 AND r.status = 'offen'
        AND ($2::uuid IS NULL OR h.station_id = $2)
      ORDER BY r.number`,
    [frameOperationId, stationId],
  );
  return rows;
}

/** Die Belegungstafel einer UHS: jedes offene Protokoll, das sie führt. */
export async function uhsBoard(
  pdb: Queryable,
  frameOperationId: string,
  stationId: string,
): Promise<BoardRecord[]> {
  const rows = await boardRows(pdb, frameOperationId, stationId);
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    kind: row.kind,
    inUhsSince: new Date(row.holder_since),
    inSectionSince:
      row.placed_since === null ? null : new Date(row.placed_since),
    sectionId: row.section_id,
  }));
}

/** Die Zahlen einer UHS für das Lagebild: keine Nummern, keine Inhalte. */
export interface UhsOccupancy {
  stationId: string;
  total: number;
  entrance: number;
  /** Je Bereich die Zahl der Patienten darin. */
  sections: Record<string, number>;
}

/**
 * Wie viele Patienten in jeder UHS und jedem ihrer Bereiche liegen (Entscheidung
 * 6). Zählen ist kein Lesezugriff.
 */
export async function countUhsOccupancy(
  pdb: Queryable,
  frameOperationId: string,
): Promise<UhsOccupancy[]> {
  const rows = await boardRows(pdb, frameOperationId, null);
  const byStation = new Map<string, UhsOccupancy>();
  for (const row of rows) {
    const entry = byStation.get(row.station_id) ?? {
      stationId: row.station_id,
      total: 0,
      entrance: 0,
      sections: {},
    };
    entry.total += 1;
    if (row.section_id === null) entry.entrance += 1;
    else
      entry.sections[row.section_id] =
        (entry.sections[row.section_id] ?? 0) + 1;
    byStation.set(row.station_id, entry);
  }
  return [...byStation.values()];
}

/** Ob gerade ein Patient im Bereich liegt (vor dem Stilllegen). */
export async function sectionOccupied(
  pdb: Queryable,
  frameOperationId: string,
  sectionId: string,
): Promise<boolean> {
  assertUuid(sectionId);
  const rows = await boardRows(pdb, frameOperationId, null);
  return rows.some((row) => row.section_id === sectionId);
}

/**
 * Legt ein Protokoll in einen Bereich der UHS, die es führt, oder mit
 * `sectionId` null zurück in den Eingang. Nur ein UHS-Gerät dieser UHS.
 */
export async function placeRecord(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  sectionId: string | null,
): Promise<void> {
  if (device.kind !== "uhs" || device.stationId === null || device.locked) {
    throw new ValidationError(NOT_WRITABLE);
  }
  const stationId = device.stationId;
  assertUuid(recordId);
  const section =
    sectionId === null
      ? null
      : await activeUhsSection(ctx.db, sectionId, stationId);
  await ctx.pdb.transaction(async (tx) => {
    const { rows } = await tx.query<{
      status: string;
      station_id: string | null;
      holder_since: Date | string;
    }>(
      `SELECT r.status, h.station_id, h.since AS holder_since
         FROM patient.records r
         JOIN patient.record_holders h ON h.record_id = r.id AND h.until IS NULL
        WHERE r.id = $1 AND r.frame_operation_id = $2
          FOR UPDATE OF r`,
      [recordId, device.frameOperationId],
    );
    const row = rows[0];
    if (!row) throw new ValidationError(RECORD_NOT_FOUND);
    if (row.status !== "offen" || row.station_id !== stationId) {
      throw new ValidationError(NOT_WRITABLE);
    }
    const { rows: current } = await tx.query<{ section_id: string }>(
      `SELECT section_id FROM patient.record_placements
        WHERE record_id = $1 AND until IS NULL
          AND station_id = $2 AND since >= $3`,
      [recordId, stationId, row.holder_since],
    );
    if ((current[0]?.section_id ?? null) === (section?.id ?? null)) {
      throw new ValidationError(
        section
          ? `Der Patient liegt schon in „${section.name}“.`
          : "Der Patient ist schon im Eingang.",
      );
    }
    await tx.query(
      `UPDATE patient.record_placements SET until = clock_timestamp()
        WHERE record_id = $1 AND until IS NULL`,
      [recordId],
    );
    if (section) {
      await tx.query(
        `INSERT INTO patient.record_placements
           (id, record_id, station_id, section_id, placed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), recordId, stationId, section.id, deviceActor(device)],
      );
    }
  });
}

/** Eine Belegung im Verlauf eines Protokolls. */
export interface RecordPlacement {
  stationId: string;
  sectionId: string;
  since: Date;
  until: Date | null;
  placedBy: string;
}

/** Alle Belegungen eines Protokolls, älteste zuerst (Verlauf, PDF/A). */
export async function recordPlacements(
  pdb: Queryable,
  recordId: string,
): Promise<RecordPlacement[]> {
  assertUuid(recordId);
  const { rows } = await pdb.query<{
    station_id: string;
    section_id: string;
    since: Date | string;
    until: Date | string | null;
    placed_by: string;
  }>(
    `SELECT station_id, section_id, since, until, placed_by
       FROM patient.record_placements WHERE record_id = $1
      ORDER BY since, id`,
    [recordId],
  );
  return rows.map((r) => ({
    stationId: r.station_id,
    sectionId: r.section_id,
    since: new Date(r.since),
    until: r.until === null ? null : new Date(r.until),
    placedBy: r.placed_by,
  }));
}

/** Die Kennzahlen einer UHS fürs Archiv: keine Nummern, keine Inhalte. */
export interface UhsArchiveFigures {
  stationId: string;
  /** Wie viele Protokolle die UHS je geführt hat. */
  patients: number;
  /** Je Bereich die höchste Zahl gleichzeitig darin liegender Patienten. */
  highest: Record<string, number>;
}

/**
 * Die Kennzahlen jeder UHS für das Rahmen-Archiv (Spezifikation 22):
 * Patienten gesamt und die höchste Belegung je Bereich. Eine Belegung endet
 * mit der Verlegung, der Übergabe an eine andere Stelle oder dem Abschluss,
 * je nachdem, was zuerst kam. Zählen ist kein Lesezugriff.
 */
export async function uhsArchiveFigures(
  pdb: Queryable,
  frameOperationId: string,
): Promise<UhsArchiveFigures[]> {
  assertUuid(frameOperationId);
  const { rows: totals } = await pdb.query<{
    station_id: string;
    patients: number;
  }>(
    `SELECT h.station_id, count(DISTINCT h.record_id)::int AS patients
       FROM patient.record_holders h
       JOIN patient.records r ON r.id = h.record_id
      WHERE r.frame_operation_id = $1 AND h.station_id IS NOT NULL
      GROUP BY h.station_id`,
    [frameOperationId],
  );
  const { rows: stays } = await pdb.query<{
    station_id: string;
    section_id: string;
    since: Date | string;
    ended: Date | string | null;
  }>(
    `SELECT p.station_id, p.section_id, p.since,
            nullif(least(coalesce(p.until, 'infinity'),
                         coalesce(h.until, 'infinity'),
                         coalesce(r.closed_at, 'infinity')),
                   'infinity') AS ended
       FROM patient.record_placements p
       JOIN patient.records r ON r.id = p.record_id
       JOIN patient.record_holders h
         ON h.record_id = p.record_id AND h.station_id = p.station_id
        AND h.since <= p.since AND (h.until IS NULL OR h.until > p.since)
      WHERE r.frame_operation_id = $1`,
    [frameOperationId],
  );
  const figures = new Map<string, UhsArchiveFigures>(
    totals.map((t) => [
      t.station_id,
      { stationId: t.station_id, patients: t.patients, highest: {} },
    ]),
  );
  const bySection = new Map<string, { station: string; at: number[][] }>();
  for (const stay of stays) {
    const entry = bySection.get(stay.section_id) ?? {
      station: stay.station_id,
      at: [],
    };
    entry.at.push([new Date(stay.since).getTime(), 1]);
    if (stay.ended !== null)
      entry.at.push([new Date(stay.ended).getTime(), -1]);
    bySection.set(stay.section_id, entry);
  }
  for (const [sectionId, { station, at }] of bySection) {
    // Wer im selben Augenblick geht und kommt, lag nicht gleichzeitig da.
    at.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let now = 0;
    let highest = 0;
    for (const [, step] of at) {
      now += step;
      highest = Math.max(highest, now);
    }
    const figure = figures.get(station);
    if (figure) figure.highest[sectionId] = highest;
  }
  return [...figures.values()];
}
