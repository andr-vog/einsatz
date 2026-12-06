import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import { insertUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { appendEntry } from "@/server/journal/journal";
import {
  findPatientDevice,
  type PatientDevice,
} from "@/server/patient-records/patient-devices";
import { placeRecord } from "@/server/patient-records/placements";
import {
  createRecord,
  saveRecordValues,
} from "@/server/patient-records/records";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import { freshDb } from "@/test/db";
import {
  journalAndStrengthIn,
  oneOfEachIn,
} from "@/test/frame-operation-fixture";
import {
  aUhs,
  signInUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { uploadsDirPerTest } from "@/test/uploads-dir";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "./create-frame-operation";
import { deleteExercise, listExercises, markAsExercise } from "./exercises";
import { getFrameOperation, insertFrameOperation } from "./frame-operations";

const uploadsDir = uploadsDirPerTest();

/** Alle Zeilen aller Tabellen, die an `frameOperationId` hängen. */
async function rowsOf(db: Db, frameOperationId: string) {
  const counts: Record<string, number> = {};
  for (const table of [
    "frame_operations",
    "journal_entries",
    "incidents",
    "sections",
    "stations",
    "map_symbols",
    "areas",
    "kml_overlays",
    "image_overlays",
    "view_links",
    "frame_operation_vehicles",
    "frame_operation_log",
    "frame_operation_members",
    "frame_operation_archives",
    "staging_stays",
    "room_devices",
    "patient_devices",
    "patient.records",
    "uhs_sections",
  ]) {
    const column = table === "frame_operations" ? "id" : "frame_operation_id";
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${table} WHERE ${column} = $1`,
      [frameOperationId],
    );
    counts[table] = rows[0].n;
  }
  return counts;
}

/** Eine Übung mit allem, was an einem Rahmeneinsatz hängen kann. */
async function aFullExercise(db: Db) {
  const op = await createFrameOperation(db, {
    name: "Übung Hochwasser",
    exercise: true,
  });
  const map = await oneOfEachIn(db, op.id);
  await journalAndStrengthIn(db, op.id);
  await db.transaction((tx) =>
    appendEntry(tx, {
      frameOperationId: op.id,
      incidentId: map.incidentId,
      text: "Patient versorgt",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    }),
  );
  await db.query(`UPDATE incidents SET section_id = $2 WHERE id = $1`, [
    map.incidentId,
    map.sectionId,
  ]);
  await db.query(
    `INSERT INTO staging_stays (id, frame_operation_id, station_id,
       frame_operation_vehicle_id, arrived_at, accepted_by)
     VALUES (gen_random_uuid(), $1, $2, $3, now(), 'anna')`,
    [op.id, map.stagingRoomId, map.frameOperationVehicleId],
  );
  const user = await insertUser(db, {
    username: "berta",
    passwordHash: "h",
    role: "fuehrung",
  });
  await db.query(
    "INSERT INTO frame_operation_members (frame_operation_id, user_id) VALUES ($1, $2)",
    [op.id, user.id],
  );
  const ctx = testPatientContext(db);
  const device = (await findPatientDevice(
    db,
    await signInUhsDevice(db, await aUhs(db, op.id)),
  )) as PatientDevice;
  const { id: recordId } = await createRecord(ctx, device, {
    kind: "einfaches-ereignis",
  });
  await saveRecordValues(ctx, device, recordId, [
    { key: "befund.notfallsituation", value: "Pflaster", base: null },
  ]);
  const [section] = (await listUhsSections(db, op.id)).filter(
    (s) => s.stationId === device.stationId,
  );
  await placeRecord(ctx, device, recordId, section.id);
  await db.query(
    `INSERT INTO patient.record_announcements
       (id, record_id, station_id, source, announced_by)
     VALUES (gen_random_uuid(), $1, $2, 'RTW 1', 'Helfer 1')`,
    [recordId, device.stationId],
  );
  await db.query(
    "UPDATE frame_operations SET status = 'closed' WHERE id = $1",
    [op.id],
  );
  await db.query(
    `INSERT INTO frame_operation_archives (frame_operation_id, created_by, sha256, pdf)
     VALUES ($1, 'anna', repeat('a', 64), 'x')`,
    [op.id],
  );
  return { op, ctx };
}

describe("creating an exercise", () => {
  it("counts exercises in a series of their own, marked T-", async () => {
    const db = await freshDb();
    const real = await createFrameOperation(db, { name: "Dienst" });
    const exercise = await createFrameOperation(db, {
      name: "Übung",
      exercise: true,
    });
    const prepared = await prepareFrameOperation(db, {
      name: "Übung 2",
      actor: "anna",
      exercise: true,
    });
    const next = await createFrameOperation(db, { name: "Dienst 2" });
    const year = new Date().getFullYear();
    expect([real, exercise, prepared, next].map((o) => o.number)).toEqual([
      `${year}-001`,
      `T-${year}-001`,
      `T-${year}-002`,
      `${year}-002`,
    ]);
    expect(exercise.exercise).toBe(true);
    expect(real.exercise).toBe(false);
  });
});

describe("listExercises", () => {
  it("lists exercises and the Rahmeneinsätze from before that may still become one", async () => {
    const db = await freshDb();
    const exercise = await createFrameOperation(db, {
      name: "Übung",
      exercise: true,
    });
    await createFrameOperation(db, { name: "Echt" });
    const { exercises, candidates } = await listExercises(db);
    expect(exercises.map((o) => o.id)).toEqual([exercise.id]);
    // Nach der Migration angelegte sind keine Kandidaten.
    expect(candidates).toEqual([]);
  });
});

describe("markAsExercise", () => {
  it("refuses a Rahmeneinsatz created after exercises existed", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Echt" });
    await expect(markAsExercise(db, op.id, "chef")).rejects.toThrow(
      "Ob ein Rahmeneinsatz eine Übung ist, lässt sich nicht ändern.",
    );
    expect((await getFrameOperation(db, op.id))?.exercise).toBe(false);
  });

  it("marks a candidate, gives it the next exercise number and notes it in both logs", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Testeinsatz" });
    // Wie ein Rahmeneinsatz, den es vor den Übungen schon gab.
    await db.exec("ALTER TABLE exercise_candidates DISABLE TRIGGER USER");
    await db.query(
      "INSERT INTO exercise_candidates (frame_operation_id) VALUES ($1)",
      [op.id],
    );
    await db.exec("ALTER TABLE exercise_candidates ENABLE TRIGGER USER");
    expect((await listExercises(db)).candidates.map((o) => o.id)).toEqual([
      op.id,
    ]);
    const year = new Date().getFullYear();

    const marked = await markAsExercise(db, op.id, "chef");

    expect(marked).toMatchObject({ exercise: true, number: `T-${year}-001` });
    const text = `Als Übung gekennzeichnet: ${year}-001 ist jetzt T-${year}-001`;
    expect(
      (await listLogEntries(db, op.id))
        .filter((e) => e.kind === "als-übung-gekennzeichnet")
        .map((e) => [e.actor, e.text]),
    ).toEqual([["chef", text]]);
    expect(
      (await listSystemLogEntries(db)).map((e) => [e.kind, e.actor, e.text]),
    ).toEqual([["übung-gekennzeichnet", "chef", `${text} („Testeinsatz“)`]]);
    // Die echte Nummer ist wieder frei.
    expect((await createFrameOperation(db, { name: "Echt" })).number).toBe(
      `${year}-001`,
    );
    await expect(markAsExercise(db, op.id, "chef")).rejects.toThrow(
      `T-${year}-001 ist schon eine Übung.`,
    );
  });
});

describe("deleteExercise", () => {
  it("deletes an exercise with everything in it, its Patientenprotokolle, key and pictures, and notes it in the Systemprotokoll", async () => {
    const db = await freshDb();
    const { op, ctx } = await aFullExercise(db);
    const other = await insertFrameOperation(db, {
      name: "Echt",
      description: null,
    });
    await oneOfEachIn(db, other.id);
    const before = await rowsOf(db, other.id);
    expect(existsSync(join(uploadsDir(), op.id))).toBe(true);

    await deleteExercise(
      { db, patient: { pdb: ctx.pdb, keys: ctx.keys } },
      op.id,
      "chef",
      op.number,
    );

    expect(
      Object.entries(await rowsOf(db, op.id)).filter(([, n]) => n > 0),
    ).toEqual([]);
    expect(await rowsOf(db, other.id)).toEqual(before);
    expect(existsSync(join(uploadsDir(), op.id))).toBe(false);
    expect(existsSync(join(uploadsDir(), other.id))).toBe(true);
    await expect(ctx.keys.get(op.id, 1)).rejects.toThrow(/vernichtet/);
    expect(
      (await listSystemLogEntries(db))
        .filter((e) => e.kind.startsWith("übung"))
        .map((e) => [e.kind, e.actor, e.text]),
    ).toEqual([
      [
        "übung-gelöscht",
        "chef",
        `Übung ${op.number} „Übung Hochwasser“ gelöscht, mit 1 Patientenprotokoll und deren Schlüssel`,
      ],
    ]);
  });

  it("refuses a real Rahmeneinsatz and changes nothing", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Echt" });
    await journalAndStrengthIn(db, op.id);
    const before = await rowsOf(db, op.id);
    await expect(
      deleteExercise(
        { db, patient: testPatientContext(db) },
        op.id,
        "chef",
        op.number,
      ),
    ).rejects.toThrow("Nur Übungen lassen sich löschen.");
    expect(await rowsOf(db, op.id)).toEqual(before);
    expect(
      (await listSystemLogEntries(db)).filter((e) =>
        e.kind.startsWith("übung"),
      ),
    ).toEqual([]);
  });

  it("refuses an exercise with Patientenprotokolle when the Patientenprotokoll is not set up", async () => {
    const db = await freshDb();
    const { op } = await aFullExercise(db);
    await expect(
      deleteExercise({ db, patient: null }, op.id, "chef", op.number),
    ).rejects.toThrow("Die Übung hat noch Patientenprotokolle.");
    expect((await rowsOf(db, op.id)).frame_operations).toBe(1);
  });

  it("asks for the number of the exercise to confirm, and changes nothing without", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, {
      name: "Übung",
      exercise: true,
    });
    for (const typed of ["", "2026-001", "T-2026-999"]) {
      await expect(
        deleteExercise({ db, patient: null }, op.id, "chef", typed),
      ).rejects.toThrow(`Zum Löschen die Nummer ${op.number} eingeben.`);
    }
    expect((await rowsOf(db, op.id)).frame_operations).toBe(1);
    await deleteExercise(
      { db, patient: null },
      op.id,
      "chef",
      ` ${op.number.toLowerCase()} `,
    );
    expect((await rowsOf(db, op.id)).frame_operations).toBe(0);
  });

  it("refuses an unknown Rahmeneinsatz", async () => {
    const db = await freshDb();
    await expect(
      deleteExercise(
        { db, patient: null },
        "00000000-0000-4000-8000-000000000000",
        "chef",
        "T-2026-001",
      ),
    ).rejects.toThrow("Den Rahmeneinsatz gibt es nicht.");
  });
});
