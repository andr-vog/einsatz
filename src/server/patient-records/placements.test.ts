import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { listEntries } from "@/server/journal/journal";
import { createStation } from "@/server/strength/stations";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import { freshDb } from "@/test/db";
import { fileKeyStore } from "./key-store";
import {
  createHelperCode,
  createUhsCode,
  findPatientDevice,
  type PatientDevice,
  redeemPatientCode,
  unlockUhsDevice,
} from "./patient-devices";
import {
  countUhsOccupancy,
  placeRecord,
  recordPlacements,
  sectionOccupied,
  uhsArchiveFigures,
  uhsBoard,
} from "./placements";
import {
  closeRecord,
  createRecord,
  handOverRecord,
  NOT_WRITABLE,
  type PatientContext,
} from "./records";

let keyDir: string;

beforeEach(() => {
  keyDir = mkdtempSync(join(tmpdir(), "einsatz-placements-"));
});

afterEach(() => {
  rmSync(keyDir, { recursive: true, force: true });
});

async function uhsDevice(db: Db, stationId: string): Promise<PatientDevice> {
  const { code } = await createUhsCode(db, { stationId, actor: "chef" });
  const { token } = await redeemPatientCode(db, { code, pin: "4711" });
  const locked = await findPatientDevice(db, token);
  if (!locked) throw new Error("kein Gerät");
  await unlockUhsDevice(db, {
    deviceId: locked.id,
    pin: "4711",
    operator: "Anna",
  });
  return (await findPatientDevice(db, token)) as PatientDevice;
}

async function setup(db: Db) {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const uhs1 = await createStation(db, {
    frameOperationId: op.id,
    name: "UHS 1",
    kind: "uhs",
    author: "anna",
  });
  const uhs2 = await createStation(db, {
    frameOperationId: op.id,
    name: "UHS 2",
    kind: "uhs",
    author: "anna",
  });
  const ctx: PatientContext = { db, pdb: db, keys: fileKeyStore(keyDir) };
  const sections = await listUhsSections(db, op.id);
  const of = (stationId: string, name: string) => {
    const section = sections.find(
      (s) => s.stationId === stationId && s.name === name,
    );
    if (!section) throw new Error(name);
    return section.id;
  };
  return { op, uhs1, uhs2, ctx, of };
}

describe("Belegung", () => {
  it("shows a new record in the entrance, then in its section after placing and moving", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });

    let [card] = await uhsBoard(db, op.id, uhs1.id);
    expect(card).toMatchObject({
      number: 1,
      sectionId: null,
      inSectionSince: null,
    });

    await placeRecord(ctx, device, id, of(uhs1.id, "Sichtung"));
    await placeRecord(ctx, device, id, of(uhs1.id, "Behandlung liegend"));
    [card] = await uhsBoard(db, op.id, uhs1.id);
    expect(card.sectionId).toBe(of(uhs1.id, "Behandlung liegend"));
    expect(card.inSectionSince).toBeInstanceOf(Date);

    const history = await recordPlacements(db, id);
    expect(
      history.map((p) => [p.sectionId, p.until === null, p.placedBy]),
    ).toEqual([
      [of(uhs1.id, "Sichtung"), false, "UHS 1 · UHS-Gerät 1 · Anna"],
      [of(uhs1.id, "Behandlung liegend"), true, "UHS 1 · UHS-Gerät 1 · Anna"],
    ]);

    await placeRecord(ctx, device, id, null);
    [card] = await uhsBoard(db, op.id, uhs1.id);
    expect(card.sectionId).toBeNull();
  });

  it("writes nothing into the ETB", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    const before = (await listEntries(db, op.id)).length;
    await placeRecord(ctx, device, id, of(uhs1.id, "Sichtung"));
    expect((await listEntries(db, op.id)).length).toBe(before);
  });

  it("refuses placing into the same section twice", async () => {
    const db = await freshDb();
    const { uhs1, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await placeRecord(ctx, device, id, of(uhs1.id, "Sichtung"));
    await expect(
      placeRecord(ctx, device, id, of(uhs1.id, "Sichtung")),
    ).rejects.toThrow(/schon in „Sichtung“/);
  });

  it("puts a handed-over record into the entrance of the new UHS and lets only that UHS place it", async () => {
    const db = await freshDb();
    const { op, uhs1, uhs2, ctx, of } = await setup(db);
    const first = await uhsDevice(db, uhs1.id);
    const second = await uhsDevice(db, uhs2.id);
    const { id } = await createRecord(ctx, first, {
      kind: "patientenprotokoll",
    });
    await placeRecord(ctx, first, id, of(uhs1.id, "Sichtung"));

    await handOverRecord(ctx, first, id, uhs2.id);

    expect(await uhsBoard(db, op.id, uhs1.id)).toEqual([]);
    expect((await uhsBoard(db, op.id, uhs2.id))[0].sectionId).toBeNull();
    await expect(
      placeRecord(ctx, first, id, of(uhs1.id, "Sichtung")),
    ).rejects.toThrow(NOT_WRITABLE);
    await expect(
      placeRecord(ctx, second, id, of(uhs1.id, "Sichtung")),
    ).rejects.toThrow(/Bereich nicht gefunden/);
    await placeRecord(ctx, second, id, of(uhs2.id, "Beobachtung"));
    expect((await uhsBoard(db, op.id, uhs2.id))[0].sectionId).toBe(
      of(uhs2.id, "Beobachtung"),
    );
  });

  it("puts a record from a helper into the entrance of the UHS it is handed to", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const { code } = await createHelperCode(db, {
      frameOperationId: op.id,
      stationId: null,
      actor: "chef",
    });
    const { token } = await redeemPatientCode(db, { code, holderName: "Max" });
    const helper = (await findPatientDevice(db, token)) as PatientDevice;
    const { id } = await createRecord(ctx, helper, {
      kind: "patientenprotokoll",
    });
    expect(await uhsBoard(db, op.id, uhs1.id)).toEqual([]);

    await handOverRecord(ctx, helper, id, uhs1.id);

    expect(await uhsBoard(db, op.id, uhs1.id)).toMatchObject([
      { id, sectionId: null },
    ]);
    await expect(placeRecord(ctx, helper, id, null)).rejects.toThrow(
      NOT_WRITABLE,
    );
  });

  it("removes a closed record from the board and refuses to place it", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
    });
    await placeRecord(ctx, device, id, of(uhs1.id, "Sichtung"));
    await closeRecord(ctx, device, id, { closure: "ohne-patientenkontakt" });

    expect(await uhsBoard(db, op.id, uhs1.id)).toEqual([]);
    expect(await sectionOccupied(db, op.id, of(uhs1.id, "Sichtung"))).toBe(
      false,
    );
    await expect(
      placeRecord(ctx, device, id, of(uhs1.id, "Beobachtung")),
    ).rejects.toThrow(NOT_WRITABLE);
  });

  it("counts patients per UHS, entrance and section without numbers", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const a = await createRecord(ctx, device, { kind: "patientenprotokoll" });
    await createRecord(ctx, device, { kind: "patientenprotokoll" });
    await placeRecord(ctx, device, a.id, of(uhs1.id, "Sichtung"));

    expect(await countUhsOccupancy(db, op.id)).toEqual([
      {
        stationId: uhs1.id,
        total: 2,
        entrance: 1,
        sections: { [of(uhs1.id, "Sichtung")]: 1 },
      },
    ]);
    expect(await sectionOccupied(db, op.id, of(uhs1.id, "Sichtung"))).toBe(
      true,
    );
  });

  it("gives the archive per UHS the patients in all and the highest occupancy per section", async () => {
    const db = await freshDb();
    const { op, uhs1, uhs2, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const sichtung = of(uhs1.id, "Sichtung");
    const liegend = of(uhs1.id, "Behandlung liegend");
    const a = await createRecord(ctx, device, { kind: "patientenprotokoll" });
    const b = await createRecord(ctx, device, { kind: "patientenprotokoll" });
    const c = await createRecord(ctx, device, { kind: "einfaches-ereignis" });
    // Nacheinander je einer in der Sichtung, zuletzt a ein zweites Mal:
    // Verlegen, Übergabe und Abschluss beenden die Belegung.
    await placeRecord(ctx, device, a.id, sichtung);
    await placeRecord(ctx, device, a.id, liegend);
    await placeRecord(ctx, device, b.id, sichtung);
    await handOverRecord(ctx, device, b.id, uhs2.id);
    await placeRecord(ctx, device, c.id, sichtung);
    await closeRecord(ctx, device, c.id, { closure: "ohne-patientenkontakt" });
    await placeRecord(ctx, device, a.id, sichtung);

    const figures = await uhsArchiveFigures(db, op.id);

    expect(figures.find((f) => f.stationId === uhs1.id)).toEqual({
      stationId: uhs1.id,
      patients: 3,
      highest: { [sichtung]: 1, [liegend]: 1 },
    });
    expect(figures.find((f) => f.stationId === uhs2.id)).toEqual({
      stationId: uhs2.id,
      patients: 1,
      highest: {},
    });
  });

  it("cannot be changed or deleted afterwards", async () => {
    const db = await freshDb();
    const { uhs1, ctx, of } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await placeRecord(ctx, device, id, of(uhs1.id, "Sichtung"));
    await expect(
      db.query("UPDATE patient.record_placements SET placed_by = 'x'"),
    ).rejects.toThrow(/nicht änderbar/);
    await expect(
      db.query("DELETE FROM patient.record_placements"),
    ).rejects.toThrow();
  });
});
