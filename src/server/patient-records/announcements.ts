import { randomUUID } from "node:crypto";
import type { ProtocolKind } from "@/patient-records/field-catalog";
import type { Queryable } from "@/server/db/db";
import { queuePush, staffOf } from "@/server/push/push";
import { assertUuid, ValidationError } from "@/server/validation";
import { deviceActor, type PatientDevice } from "./patient-devices";
import { lockForDevice, NOT_WRITABLE, type PatientContext } from "./records";

/**
 * Ankündigung (Spezifikation 22, Etappe 3): Ein Helfergerät, das ein offenes
 * Protokoll führt, meldet einer UHS den Patienten, der gleich kommt. Sie
 * gilt, bis jemand anderes das Protokoll führt, es abgeschlossen ist oder
 * das Gerät sie zurückzieht; so endet sie mit der Übergabe von selbst. Keine
 * Gesundheitsdaten, kein ETB-Eintrag.
 */

/** Wie viele Minuten bis zum Eintreffen sich höchstens angeben lassen. */
export const ANNOUNCE_MINUTES_MAX = 240;

/** Eine Ankündigung, die gerade gilt. */
export interface Announcement {
  recordId: string;
  number: number;
  kind: ProtocolKind;
  stationId: string;
  /** Wer meldet: der Funkrufname des Fahrzeugs oder „Helfer 3“. */
  source: string;
  announcedAt: Date;
  /** Wann der Patient ca. eintrifft; null ohne Angabe. */
  expectedAt: Date | null;
}

interface AnnouncementRow {
  record_id: string;
  number: number;
  kind: ProtocolKind;
  station_id: string;
  source: string;
  announced_at: Date | string;
  expected_at: Date | string | null;
}

/**
 * Was eine Ankündigung gelten lässt: nicht zurückgezogen, das Protokoll
 * offen und noch bei dem, der es ankündigte (die Übergabe beendet sie).
 */
const ACTIVE = `a.withdrawn_at IS NULL AND r.status = 'offen'
  AND h.since <= a.announced_at AND h.station_id IS DISTINCT FROM a.station_id`;

const toAnnouncement = (row: AnnouncementRow): Announcement => ({
  recordId: row.record_id,
  number: row.number,
  kind: row.kind,
  stationId: row.station_id,
  source: row.source,
  announcedAt: new Date(row.announced_at),
  expectedAt: row.expected_at === null ? null : new Date(row.expected_at),
});

/** Die geltenden Ankündigungen eines Rahmeneinsatzes, je UHS oder für eine. */
export async function listAnnouncements(
  pdb: Queryable,
  frameOperationId: string,
  stationId: string | null = null,
): Promise<Announcement[]> {
  assertUuid(frameOperationId);
  if (stationId !== null) assertUuid(stationId);
  const { rows } = await pdb.query<AnnouncementRow>(
    `SELECT a.record_id, r.number, r.kind, a.station_id, a.source,
            a.announced_at, a.expected_at
       FROM patient.record_announcements a
       JOIN patient.records r ON r.id = a.record_id
       JOIN patient.record_holders h ON h.record_id = r.id AND h.until IS NULL
      WHERE r.frame_operation_id = $1 AND ${ACTIVE}
        AND ($2::uuid IS NULL OR a.station_id = $2)
      ORDER BY coalesce(a.expected_at, a.announced_at), r.number`,
    [frameOperationId, stationId],
  );
  return rows.map(toAnnouncement);
}

/** Die geltende Ankündigung eines Protokolls, sonst null. */
export async function currentAnnouncement(
  pdb: Queryable,
  recordId: string,
): Promise<Announcement | null> {
  assertUuid(recordId);
  const { rows } = await pdb.query<AnnouncementRow>(
    `SELECT a.record_id, r.number, r.kind, a.station_id, a.source,
            a.announced_at, a.expected_at
       FROM patient.record_announcements a
       JOIN patient.records r ON r.id = a.record_id
       JOIN patient.record_holders h ON h.record_id = r.id AND h.until IS NULL
      WHERE a.record_id = $1 AND ${ACTIVE}`,
    [recordId],
  );
  return rows[0] ? toAnnouncement(rows[0]) : null;
}

function readMinutes(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > ANNOUNCE_MINUTES_MAX
  ) {
    throw new ValidationError(
      `Eintreffen in 0 bis ${ANNOUNCE_MINUTES_MAX} Minuten angeben.`,
    );
  }
  return value;
}

/** Sperrt ein Protokoll, das das Helfergerät führt und offen ist. */
async function lockOwnOpen(
  tx: Queryable,
  device: PatientDevice,
  recordId: string,
  now: Date,
) {
  if (device.kind !== "helfer") throw new ValidationError(NOT_WRITABLE);
  const locked = await lockForDevice(tx, device, recordId, now);
  if (!locked.access.write) throw new ValidationError(NOT_WRITABLE);
  return locked;
}

/** Zieht die offene Ankündigung zurück; ob es eine gab. */
async function withdrawOpen(tx: Queryable, recordId: string): Promise<boolean> {
  const { rows } = await tx.query(
    `UPDATE patient.record_announcements SET withdrawn_at = clock_timestamp()
      WHERE record_id = $1 AND withdrawn_at IS NULL RETURNING id`,
    [recordId],
  );
  return rows.length > 0;
}

/**
 * Kündigt den Patienten eines offenen Protokolls, das das Helfergerät führt,
 * einer UHS des Rahmeneinsatzes an. Eine frühere Ankündigung desselben
 * Protokolls ersetzt sie.
 */
export async function announceRecord(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
  input: { stationId: string; minutes?: unknown },
): Promise<void> {
  const now = ctx.now ?? new Date();
  assertUuid(recordId);
  assertUuid(input.stationId);
  const minutes = readMinutes(input.minutes);
  const { rows: stations } = await ctx.db.query<{ name: string }>(
    `SELECT name FROM stations
      WHERE id = $1 AND frame_operation_id = $2 AND kind = 'uhs'`,
    [input.stationId, device.frameOperationId],
  );
  if (!stations[0]) throw new ValidationError("Stelle nicht gefunden.");
  await ctx.pdb.transaction(async (tx) => {
    await lockOwnOpen(tx, device, recordId, now);
    await withdrawOpen(tx, recordId);
    await tx.query(
      `INSERT INTO patient.record_announcements
         (id, record_id, station_id, source, announced_by, expected_at)
       VALUES ($1, $2, $3, $4, $5,
               CASE WHEN $6::int IS NULL THEN NULL
                    ELSE clock_timestamp() + make_interval(mins => $6::int) END)`,
      [
        randomUUID(),
        recordId,
        input.stationId,
        device.vehicle?.callSign ?? `Helfer ${device.number}`,
        deviceActor(device),
        minutes,
      ],
    );
  });
  // Die Eingeteilten der UHS erfahren es auch auf dem Handy, ohne
  // Patientendaten: nur von wem und wann etwa.
  await queuePush(ctx.db, await staffOf(ctx.db, input.stationId), {
    title: `Patient angekündigt für ${stations[0].name}`,
    body: `${device.vehicle?.callSign ?? "Ein Helfer"}${
      minutes === null ? "" : ` · in etwa ${minutes} min`
    }`,
    url: "/h",
    tag: `ankuendigung-${recordId}`,
    urgent: true,
  });
}

/** Zieht die Ankündigung eines Protokolls zurück, das das Gerät führt. */
export async function withdrawAnnouncement(
  ctx: PatientContext,
  device: PatientDevice,
  recordId: string,
): Promise<void> {
  const now = ctx.now ?? new Date();
  assertUuid(recordId);
  await ctx.pdb.transaction(async (tx) => {
    await lockOwnOpen(tx, device, recordId, now);
    if (!(await withdrawOpen(tx, recordId)))
      throw new ValidationError(ANNOUNCEMENT_NOT_FOUND);
  });
}

export const ANNOUNCEMENT_NOT_FOUND = "Der Patient ist nicht angekündigt.";
