import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AuthenticatedUser, Role } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { listEntries } from "@/server/journal/journal";
import { createStation } from "@/server/strength/stations";
import { finishHandedIncident } from "@/server/uhs/uhs-handovers";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import {
  assignVehicle,
  deployForeignVehicleDirect,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import {
  aHelperAccount,
  aHelperDevice,
  aUhsAccount,
} from "@/test/patient-device";
import { saveFramePatientSettings } from "./frame-settings";
import { fileKeyStore } from "./key-store";
import {
  accountPatientDevice,
  createUhsCode,
  findPatientDevice,
  type PatientDevice,
  redeemPatientCode,
  unlockUhsDevice,
} from "./patient-devices";
import { placeRecord } from "./placements";
import { listRecordReads } from "./read-log";
import {
  addRecordAddendum,
  closeIncidentFromDevice,
  closeRecord,
  countOpenRecords,
  countRecords,
  createRecord,
  deviceIncidents,
  finishRecord,
  HELPER_ACCESS_AFTER_MS,
  handOverRecord,
  KIND_NOT_OFFERED,
  linkRecordIncident,
  listLagePatients,
  listRecords,
  NOT_WRITABLE,
  type PatientContext,
  RECORD_NOT_FOUND,
  type RecordViewer,
  readRecord,
  readRecordForArchive,
  saveRecordValues,
} from "./records";
import {
  publishPatientRecordTemplate,
  readPatientRecordTemplate,
  savePatientRecordTemplateDraft,
} from "./templates";

let keyDir: string;

beforeEach(() => {
  keyDir = mkdtempSync(join(tmpdir(), "einsatz-records-"));
});

afterEach(() => {
  rmSync(keyDir, { recursive: true, force: true });
});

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
  return { op, uhs1, uhs2, ctx };
}

async function uhsDevice(
  db: Db,
  stationId: string,
  operator = "Anna",
): Promise<PatientDevice> {
  const { code } = await createUhsCode(db, { stationId, actor: "chef" });
  const { token } = await redeemPatientCode(db, { code, pin: "4711" });
  const locked = await findPatientDevice(db, token);
  if (!locked) throw new Error("kein Gerät");
  await unlockUhsDevice(db, { deviceId: locked.id, pin: "4711", operator });
  return (await findPatientDevice(db, token)) as PatientDevice;
}

const helperDevice = (db: Db, frameOperationId: string) =>
  aHelperDevice(db, frameOperationId);

/** „Max Muster (RTW ab12)“: so heißt ein Helfer als Halter. */
const holderOf = (helper: PatientDevice) =>
  `${helper.holderName} (${helper.vehicle?.callSign})`;

const user = (role: Role): AuthenticatedUser =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    username: role === "fuehrung" ? "chef" : role,
    role,
  }) as AuthenticatedUser;

const asUser = (role: Role, frameOperationId: string): RecordViewer => ({
  kind: "user",
  user: user(role),
  frameOperationId,
  browser: "Browser 3f9a1c2e",
});

const asDevice = (device: PatientDevice): RecordViewer => ({
  kind: "device",
  device,
});

describe("createRecord", () => {
  it("numbers records per Rahmeneinsatz, prefills the Organisation and writes Aufnahme into the ETB", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);

    const first = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    const second = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
      lateEntry: true,
    });

    expect([first.number, second.number]).toEqual([1, 2]);
    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record).toMatchObject({
      kind: "patientenprotokoll",
      status: "offen",
      holder: "UHS 1",
      createdBy: "UHS 1 · UHS-Gerät 1 · Anna",
      lateEntry: false,
      access: { read: true, write: true, addend: false },
    });
    expect(record?.values["einsatz.organisation"]).toBe(
      "DRK-Kreisverband Ludwigsburg e.V. und seine angeschlossenen Einsatzeinheiten und Ortsvereine",
    );
    expect((await readRecord(ctx, asDevice(device), 2))?.lateEntry).toBe(true);
    const etb = await listEntries(db, op.id);
    expect(
      etb.filter((e) => e.type === "patient-aufgenommen").map((e) => e.text),
    ).toEqual([
      "P 1 in UHS 1 aufgenommen",
      "P 2 in UHS 1 aufgenommen (nacherfasst)",
    ]);
    expect(etb.at(-1)?.author).toBe("UHS 1 · UHS-Gerät 1 · Anna");
    expect((await listLogEntries(db, op.id)).map((e) => e.text)).toContain(
      "P 1 angelegt (Patientenprotokoll)",
    );
    expect(await countOpenRecords(db, op.id)).toBe(2);
  });

  it("counts the records of the Rahmeneinsatz, open and in all, for the mobile view", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    expect(await countRecords(db, op.id)).toEqual({ open: 0, total: 0 });

    await createRecord(ctx, device, { kind: "patientenprotokoll" });
    const { id } = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
    });
    await closeRecord(ctx, device, id, { closure: "entlassung" });

    expect(await countRecords(db, op.id)).toEqual({ open: 1, total: 2 });
  });

  it("takes number, Stichwort, address and time from a linked Einsatz", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer gestürzt",
      keyword: "RD 1",
      address: "Hauptstraße 3",
      actor: "anna",
    });

    await createRecord(ctx, device, {
      kind: "patientenprotokoll",
      incidentId: incident.id,
    });

    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record?.incident).toEqual({
      id: incident.id,
      number: 1,
      title: "Läufer gestürzt",
    });
    expect(record?.values).toMatchObject({
      "einsatz.einsatz": "E 1 Läufer gestürzt",
      "einsatz.stichwort": "RD 1",
      "einsatz.adresse": "Hauptstraße 3",
    });
    expect(record?.values["zeiten.alarmierung"]).toEqual(expect.any(String));
  });

  it("links an Einsatz the Einsatzleitung handed over to this UHS, not one handed to another or done", async () => {
    const db = await freshDb();
    const { op, uhs1, uhs2, ctx } = await setup(db);
    const own = await uhsDevice(db, uhs1.id);
    const other = await uhsDevice(db, uhs2.id);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 23",
      address: "Ziel",
      actor: "anna",
    });
    await closeIncident(db, {
      id: incident.id,
      actor: "chef",
      handOverTo: uhs1.id,
    });

    await expect(
      createRecord(ctx, other, {
        kind: "patientenprotokoll",
        incidentId: incident.id,
      }),
    ).rejects.toThrow("Einsatz nicht gefunden.");
    await createRecord(ctx, own, {
      kind: "patientenprotokoll",
      incidentId: incident.id,
    });
    const record = await readRecord(ctx, asDevice(own), 1);
    expect(record?.incident?.id).toBe(incident.id);
    expect(record?.values["einsatz.adresse"]).toBe("Ziel");

    await finishHandedIncident(db, own, incident.id);
    await expect(
      createRecord(ctx, own, {
        kind: "patientenprotokoll",
        incidentId: incident.id,
      }),
    ).rejects.toThrow("Einsatz nicht gefunden.");
  });

  it("refuses an unknown kind, an Einsatz of another Rahmeneinsatz and a Rahmeneinsatz in Vorbereitung", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const other = await createFrameOperation(db, { name: "Fest" });
    const foreign = await createIncident(db, {
      frameOperationId: other.id,
      title: "Anders",
      actor: "anna",
    });
    await expect(createRecord(ctx, device, { kind: "brief" })).rejects.toThrow(
      "Unbekannte Protokollart.",
    );
    await expect(
      createRecord(ctx, device, {
        kind: "patientenprotokoll",
        incidentId: foreign.id,
      }),
    ).rejects.toThrow("Einsatz nicht gefunden.");

    const planned = await insertFrameOperation(db, {
      name: "Später",
      description: null,
    });
    await db.query(
      "UPDATE frame_operations SET status = 'planned' WHERE id = $1",
      [planned.id],
    );
    await expect(
      createRecord(
        ctx,
        { ...device, frameOperationId: planned.id },
        { kind: "patientenprotokoll" },
      ),
    ).rejects.toThrow(/Vorbereitung/);
  });

  it("keeps the template version a record was created with", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    await createRecord(ctx, device, { kind: "einfaches-ereignis" });
    const template = await readPatientRecordTemplate(db, "einfaches-ereignis");
    await savePatientRecordTemplateDraft(
      db,
      "einfaches-ereignis",
      {
        sections: [
          { ...template.draft.sections[0], title: "Neu" },
          ...template.draft.sections.slice(1),
        ],
      },
      "admin",
    );
    await publishPatientRecordTemplate(db, "einfaches-ereignis", "admin");
    await createRecord(ctx, device, { kind: "einfaches-ereignis" });

    const [old, renewed] = [
      await readRecord(ctx, asDevice(device), 1),
      await readRecord(ctx, asDevice(device), 2),
    ];
    expect(old?.template.version).toBe(1);
    expect(renewed?.template.version).toBe(2);
    expect(renewed?.template.content.sections[0].title).toBe("Neu");
  });
});

describe("Konfiguration je Rahmeneinsatz", () => {
  const laeufer = {
    kind: "custom",
    id: "eigen-re-laeufer",
    type: "text",
    label: "Läufernummer",
    required: true,
    choices: [],
    kinds: ["patientenprotokoll"],
  };

  it("rejects a Protokollart switched off in the Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings: { disabledKinds: ["verzichtserklaerung"], extraFields: [] },
      actor: "chef",
    });

    await expect(
      createRecord(ctx, device, { kind: "verzichtserklaerung" }),
    ).rejects.toThrow(KIND_NOT_OFFERED);
    await createRecord(ctx, device, { kind: "patientenprotokoll" });
  });

  it("adds the extra fields in front, stores their values and requires them on closing", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings: { disabledKinds: [], extraFields: [laeufer] },
      actor: "chef",
    });
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await createRecord(ctx, device, { kind: "einfaches-ereignis" });

    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record?.template.content.sections[0]).toEqual({
      id: "rahmeneinsatz",
      title: "Angaben zum Rahmeneinsatz",
      items: [
        {
          kind: "custom",
          id: "eigen-re-laeufer",
          type: "text",
          label: "Läufernummer",
          required: true,
          choices: [],
        },
      ],
    });
    const other = await readRecord(ctx, asDevice(device), 2);
    expect(
      other?.template.content.sections.map((section) => section.id),
    ).not.toContain("rahmeneinsatz");

    await expect(
      closeRecord(ctx, device, id, { closure: "entlassung" }),
    ).rejects.toThrow("Läufernummer");
    await saveRecordValues(ctx, device, id, [
      { key: "eigen-re-laeufer", value: "1234", base: null },
    ]);
    expect((await readRecord(ctx, asDevice(device), 1))?.values).toMatchObject({
      "eigen-re-laeufer": "1234",
    });
  });

  it("keeps the extra fields a record was created with when the configuration changes", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings: { disabledKinds: [], extraFields: [laeufer] },
      actor: "chef",
    });
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await saveFramePatientSettings(db, {
      frameOperationId: op.id,
      settings: { disabledKinds: [], extraFields: [] },
      actor: "chef",
    });
    await createRecord(ctx, device, { kind: "patientenprotokoll" });

    const kept = await readRecord(ctx, asDevice(device), 1);
    expect(kept?.template.content.sections[0].id).toBe("rahmeneinsatz");
    await saveRecordValues(ctx, device, id, [
      { key: "eigen-re-laeufer", value: "77", base: null },
    ]);
    const fresh = await readRecord(ctx, asDevice(device), 2);
    expect(fresh?.template.content.sections[0].id).not.toBe("rahmeneinsatz");
    await expect(
      db.query("UPDATE patient.records SET extra_fields = '[]' WHERE id = $1", [
        id,
      ]),
    ).rejects.toThrow("lassen sich nicht ändern");
  });
});

describe("saveRecordValues", () => {
  it("stores every change encrypted with author and keeps the history", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });

    const first = await saveRecordValues(ctx, device, id, [
      { key: "personalien.nachname", value: "Maier", base: null },
      {
        key: "befund.naca",
        value:
          "2 – abklärungs- und behandlungsbedürftig, in der Regel ambulant",
        base: null,
      },
    ]);
    await saveRecordValues(ctx, device, id, [
      {
        key: "personalien.nachname",
        value: "Meier",
        base: first["personalien.nachname"],
      },
    ]);

    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record?.values["personalien.nachname"]).toBe("Meier");
    expect(
      record?.history
        .filter((c) => c.key === "personalien.nachname")
        .map((c) => [c.value, c.changedBy, c.device]),
    ).toEqual([
      ["Maier", "UHS 1 · UHS-Gerät 1 · Anna", "UHS-Gerät 1"],
      ["Meier", "UHS 1 · UHS-Gerät 1 · Anna", "UHS-Gerät 1"],
    ]);
    const { rows } = await db.query<{ value: string }>(
      "SELECT value FROM patient.record_values",
    );
    expect(rows.every((r) => r.value.startsWith("pp1:"))).toBe(true);
    expect(rows.some((r) => r.value.includes("Meier"))).toBe(false);
  });

  it("refuses a change on top of one it has not seen, and stores nothing", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await saveRecordValues(ctx, device, id, [
      { key: "personalien.nachname", value: "Maier", base: null },
    ]);

    await expect(
      saveRecordValues(ctx, device, id, [
        { key: "personalien.vorname", value: "Eva", base: null },
        { key: "personalien.nachname", value: "Huber", base: null },
      ]),
    ).rejects.toThrow(/Inzwischen auf einem anderen Gerät geändert: Nachname/);
    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record?.values["personalien.vorname"]).toBeUndefined();
  });

  it("refuses keys outside the template version, doubled keys and invalid values", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
    });
    const save = (changes: unknown) =>
      saveRecordValues(ctx, device, id, changes);
    await expect(
      save([{ key: "personalien.nachname", value: "x", base: null }]),
    ).rejects.toThrow(/Unbekanntes oder doppeltes Feld/);
    await expect(
      save([
        { key: "befund.notfallsituation", value: "a", base: null },
        { key: "befund.notfallsituation", value: "b", base: null },
      ]),
    ).rejects.toThrow(/Unbekanntes oder doppeltes Feld/);
    await expect(
      save([{ key: "personalien.vertraulich", value: "ja", base: null }]),
    ).rejects.toThrow(/Ja oder nein/);
    await expect(save([])).rejects.toThrow("Ungültige Änderungen.");
    await expect(save("x")).rejects.toThrow("Ungültige Änderungen.");
  });

  it("lets only the holding device write, and nobody after closure", async () => {
    const db = await freshDb();
    const { op, uhs1, uhs2, ctx } = await setup(db);
    const own = await uhsDevice(db, uhs1.id);
    const sameUhs = await uhsDevice(db, uhs1.id, "Bert");
    const otherUhs = await uhsDevice(db, uhs2.id);
    const helper = await helperDevice(db, op.id);
    const { id } = await createRecord(ctx, own, { kind: "einfaches-ereignis" });
    const change = [{ key: "befund.notfallsituation", value: "x", base: null }];

    await saveRecordValues(ctx, sameUhs, id, change);
    await expect(saveRecordValues(ctx, otherUhs, id, change)).rejects.toThrow(
      RECORD_NOT_FOUND,
    );
    await expect(saveRecordValues(ctx, helper, id, change)).rejects.toThrow(
      RECORD_NOT_FOUND,
    );
    await closeRecord(ctx, own, id, { closure: "entlassung" });
    await expect(
      saveRecordValues(ctx, own, id, [
        { key: "befund.notfallsituation", value: "y", base: null },
      ]),
    ).rejects.toThrow(NOT_WRITABLE);
  });
});

describe("readRecordForArchive", () => {
  it("reads all contents for the PDF/A, also name and address under Erhöhte Vertraulichkeit, without a read entry", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "kleines-protokoll",
    });
    await saveRecordValues(ctx, device, id, [
      { key: "personalien.nachname", value: "Maier", base: null },
      { key: "personalien.vertraulich", value: true, base: null },
    ]);
    const record = await readRecordForArchive(ctx, id);
    expect(record.values["personalien.nachname"]).toBe("Maier");
    expect(record.confidentialHidden).toBe(false);
    expect(record.holders.map((h) => h.holder)).toEqual(["UHS 1"]);
    expect(await listRecordReads(db, id)).toEqual([]);
    await expect(
      readRecordForArchive(ctx, "00000000-0000-4000-8000-000000000009"),
    ).rejects.toThrow(RECORD_NOT_FOUND);
  });
});

describe("access", () => {
  it("shows a record to Führung and Mitarbeit with contents, to Admin only after the Rahmeneinsatz, and logs reads, the same read once a minute", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "kleines-protokoll",
    });
    await saveRecordValues(ctx, device, id, [
      { key: "personalien.nachname", value: "Maier", base: null },
    ]);

    const chef = await readRecord(ctx, asUser("fuehrung", op.id), 1);
    expect(chef?.values["personalien.nachname"]).toBe("Maier");
    expect(chef?.access).toMatchObject({ read: true, write: false });
    expect(await readRecord(ctx, asUser("mitarbeit", op.id), 1)).not.toBeNull();
    expect(await readRecord(ctx, asUser("admin", op.id), 1)).toBeNull();
    expect(
      (await listRecords(ctx, asUser("admin", op.id))).map((r) => r.number),
    ).toEqual([1]);

    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    expect(await readRecord(ctx, asUser("admin", op.id), 1)).not.toBeNull();
    expect(await readRecord(ctx, asUser("fuehrung", op.id), 1)).not.toBeNull();
    expect(await readRecord(ctx, asUser("mitarbeit", op.id), 1)).toBeNull();
    expect(await readRecord(ctx, asUser("helfer", op.id), 1)).toBeNull();

    expect(
      (await listRecordReads(db, id)).map((r) => [r.reader, r.device]),
    ).toEqual([
      ["chef", "Browser 3f9a1c2e"],
      ["mitarbeit", "Browser 3f9a1c2e"],
      ["admin", "Browser 3f9a1c2e"],
    ]);
    // Der zweite Zugriff der Führung liegt in derselben Minute: kein neuer Eintrag.
    const inAMinute = new Date(Date.now() + 61_000);
    await readRecord({ ...ctx, now: inAMinute }, asUser("fuehrung", op.id), 1);
    expect((await listRecordReads(db, id)).map((r) => r.reader)).toEqual([
      "chef",
      "mitarbeit",
      "admin",
      "chef",
    ]);
  });

  it("hides name and address from Mitarbeit under Erhöhte Vertraulichkeit, also in the history", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "kleines-protokoll",
    });
    await saveRecordValues(ctx, device, id, [
      { key: "personalien.nachname", value: "Maier", base: null },
      { key: "personalien.geschlecht", value: "weiblich", base: null },
      { key: "personalien.vertraulich", value: true, base: null },
    ]);

    const elw = await readRecord(ctx, asUser("mitarbeit", op.id), 1);
    expect(elw?.confidentialHidden).toBe(true);
    // Die Führung aus der Einteilung (Helfer) liest wie die Mitarbeit.
    const lead = await readRecord(ctx, asUser("helfer", op.id), 1);
    expect(lead?.confidentialHidden).toBe(true);
    expect(lead?.values["personalien.nachname"]).toBeUndefined();
    expect(elw?.values["personalien.nachname"]).toBeUndefined();
    expect(elw?.values["personalien.geschlecht"]).toBe("weiblich");
    expect(JSON.stringify(elw?.history)).not.toContain("Maier");
    const chef = await readRecord(ctx, asUser("fuehrung", op.id), 1);
    expect(chef?.values["personalien.nachname"]).toBe("Maier");
  });

  it("keeps records of one UHS from another, and of another Rahmeneinsatz from all", async () => {
    const db = await freshDb();
    const { op, uhs1, uhs2, ctx } = await setup(db);
    const own = await uhsDevice(db, uhs1.id);
    const other = await uhsDevice(db, uhs2.id);
    await createRecord(ctx, own, { kind: "einfaches-ereignis" });

    expect(await readRecord(ctx, asDevice(other), 1)).toBeNull();
    expect(await listRecords(ctx, asDevice(other))).toEqual([]);
    const elsewhere = await createFrameOperation(db, { name: "Fest" });
    expect(
      await readRecord(ctx, asUser("fuehrung", elsewhere.id), 1),
    ).toBeNull();
    expect(
      (await listRecords(ctx, asDevice(own))).map((r) => r.number),
    ).toEqual([1]);
    expect(
      await readRecord(ctx, asDevice({ ...own, locked: true }), 1),
    ).toBeNull();
    expect(await listRecords(ctx, asUser("fuehrung", op.id))).toHaveLength(1);
  });

  it("lets a helper read their record until 20 minutes after closure", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    const helper = await helperDevice(db, op.id);
    const { id } = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
    });
    const closedAt = new Date();
    await closeRecord({ ...ctx, now: closedAt }, helper, id, {
      closure: "entlassung",
    });

    const soon = new Date(closedAt.getTime() + HELPER_ACCESS_AFTER_MS - 1000);
    const late = new Date(closedAt.getTime() + HELPER_ACCESS_AFTER_MS + 1000);
    expect(
      await readRecord({ ...ctx, now: soon }, asDevice(helper), 1),
    ).toMatchObject({ access: { write: false, addend: true } });
    expect(
      await readRecord({ ...ctx, now: late }, asDevice(helper), 1),
    ).toBeNull();
    expect(await listRecords({ ...ctx, now: late }, asDevice(helper))).toEqual(
      [],
    );
  });
});

describe("handOverRecord", () => {
  it("passes a helper's record to a UHS, which writes on, while the helper reads for 20 minutes", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const helper = await helperDevice(db, op.id);
    const uhs = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, helper, {
      kind: "patientenprotokoll",
    });
    expect(await readRecord(ctx, asDevice(uhs), 1)).toBeNull();
    const at = new Date();

    await handOverRecord({ ...ctx, now: at }, helper, id, uhs1.id);

    const atUhs = await readRecord(ctx, asDevice(uhs), 1);
    expect(atUhs).toMatchObject({ holder: "UHS 1", access: { write: true } });
    expect(atUhs?.holders.map((h) => h.holder)).toEqual([
      holderOf(helper),
      "UHS 1",
    ]);
    await expect(
      saveRecordValues(ctx, helper, id, [
        { key: "befund.notfallsituation", value: "x", base: null },
      ]),
    ).rejects.toThrow(NOT_WRITABLE);
    const late = new Date(Date.now() + HELPER_ACCESS_AFTER_MS + 1000);
    expect(
      await readRecord({ ...ctx, now: late }, asDevice(helper), 1),
    ).toBeNull();
    expect((await listEntries(db, op.id)).map((e) => e.text)).toEqual(
      expect.arrayContaining([
        `P 1 von ${holderOf(helper)} aufgenommen`,
        "P 1 an UHS 1 übergeben",
      ]),
    );
    await expect(handOverRecord(ctx, uhs, id, uhs1.id)).rejects.toThrow(
      "Das Protokoll ist schon bei UHS 1.",
    );
  });

  it("keeps the record readable for the UHS that handed it over", async () => {
    const db = await freshDb();
    const { uhs1, uhs2, ctx } = await setup(db);
    const first = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, first, {
      kind: "einfaches-ereignis",
    });
    await handOverRecord(ctx, first, id, uhs2.id);
    expect(await readRecord(ctx, asDevice(first), 1)).toMatchObject({
      holder: "UHS 2",
      access: { read: true, write: false },
    });
  });

  it("refuses a Stelle that is no UHS of the Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const posten = await createStation(db, {
      frameOperationId: op.id,
      name: "Posten",
      kind: "stelle",
      author: "anna",
    });
    const { id } = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
    });
    await expect(handOverRecord(ctx, device, id, posten.id)).rejects.toThrow(
      "Stelle nicht gefunden.",
    );
  });
});

describe("UHS über das Konto", () => {
  async function uhsAccount(
    db: Db,
    frameOperationId: string,
    stationId: string,
    lead = false,
  ) {
    const { userId } = await aUhsAccount(db, frameOperationId, stationId, {
      lead,
    });
    return (await accountPatientDevice(db, userId)) as PatientDevice;
  }

  it("lets a UHS-Helfer write like the UHS, but read what left the UHS only 20 minutes", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const tablet = await uhsDevice(db, uhs1.id);
    const helper = await uhsAccount(db, op.id, uhs1.id);
    const lead = await uhsAccount(db, op.id, uhs1.id, true);
    const { id } = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
    });
    await saveRecordValues(ctx, tablet, id, [
      { key: "befund.notfallsituation", value: "x", base: null },
    ]);
    const closedAt = new Date();
    await closeRecord({ ...ctx, now: closedAt }, helper, id, {
      closure: "entlassung",
    });

    const soon = new Date(closedAt.getTime() + HELPER_ACCESS_AFTER_MS - 1000);
    const late = new Date(closedAt.getTime() + HELPER_ACCESS_AFTER_MS + 1000);
    expect(
      await readRecord({ ...ctx, now: soon }, asDevice(helper), 1),
    ).toMatchObject({ access: { addend: true } });
    expect(
      await readRecord({ ...ctx, now: late }, asDevice(helper), 1),
    ).toBeNull();
    expect(await listRecords({ ...ctx, now: late }, asDevice(helper))).toEqual(
      [],
    );
    expect(
      await readRecord({ ...ctx, now: late }, asDevice(lead), 1),
    ).not.toBeNull();
    expect(
      await readRecord({ ...ctx, now: late }, asDevice(tablet), 1),
    ).not.toBeNull();
    expect(
      (await listEntries(db, op.id)).map((e) => [e.author, e.text]),
    ).toContainEqual(["UHS 1 · Max Muster", "P 1 in UHS 1 aufgenommen"]);
  });
});

describe("Bereiche im Verlauf", () => {
  it("shows each Bereich with its UHS, ending at the move, the handover or the close", async () => {
    const db = await freshDb();
    const { op, uhs1, uhs2, ctx } = await setup(db);
    const first = await uhsDevice(db, uhs1.id);
    const second = await uhsDevice(db, uhs2.id, "Bert");
    const sections = await listUhsSections(db, op.id);
    const of = (stationId: string, name: string) =>
      sections.find((s) => s.stationId === stationId && s.name === name)?.id ??
      "";
    const { id } = await createRecord(ctx, first, {
      kind: "einfaches-ereignis",
    });
    await placeRecord(ctx, first, id, of(uhs1.id, "Sichtung"));
    await placeRecord(ctx, first, id, of(uhs1.id, "Beobachtung"));
    await handOverRecord(ctx, first, id, uhs2.id);
    await placeRecord(ctx, second, id, of(uhs2.id, "Sichtung"));
    await closeRecord(ctx, second, id, { closure: "ohne-patientenkontakt" });

    const detail = await readRecordForArchive(ctx, id);

    expect(detail.placements.map((p) => p.section)).toEqual([
      "UHS 1 · Sichtung",
      "UHS 1 · Beobachtung",
      "UHS 2 · Sichtung",
    ]);
    const [sichtung, beobachtung, last] = detail.placements;
    // Jeder Bereich endet, wo das Nächste beginnt (auf die Sekunde).
    const gap = (a: Date | null, b: Date | null) =>
      Math.abs((a?.getTime() ?? Number.NaN) - (b?.getTime() ?? 0));
    expect(gap(sichtung.until, beobachtung.since)).toBeLessThan(1000);
    expect(gap(beobachtung.until, detail.holders[1].since)).toBeLessThan(1000);
    expect(gap(last.until, detail.closedAt)).toBeLessThan(1000);
    expect(last.placedBy).toContain("Bert");
  });
});

describe("closeRecord", () => {
  it("closes with the Übergabe an den Rettungsdienst, fills call sign, destination and time, and writes it into the ETB", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await expect(
      closeRecord(ctx, device, id, { closure: "rettungsdienst" }),
    ).rejects.toThrow("Der Funkrufname fehlt.");

    await closeRecord(ctx, device, id, {
      closure: "rettungsdienst",
      callSign: " RTW 1/83-1 ",
      destination: "Klinikum Ludwigsburg",
    });

    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record).toMatchObject({
      status: "abgeschlossen",
      closure: "rettungsdienst",
      closedBy: "UHS 1 · UHS-Gerät 1 · Anna",
      access: { write: false, addend: true },
    });
    expect(record?.values).toMatchObject({
      "uebergabe.funkrufname": "RTW 1/83-1",
      "uebergabe.transportziel": "Klinikum Ludwigsburg",
    });
    expect(record?.values["zeiten.uebergabe"]).toEqual(expect.any(String));
    const etb = await listEntries(db, op.id);
    expect(etb.at(-1)).toMatchObject({
      text: "P 1 an RTW 1/83-1 übergeben",
      type: "patient-übergeben",
    });
    expect(etb.map((e) => e.text).join()).not.toContain("Klinikum");
    expect(await countOpenRecords(db, op.id)).toBe(0);
  });

  it("asks for the required fields, except without patient contact", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const template = await readPatientRecordTemplate(db, "einfaches-ereignis");
    const [first, ...rest] = template.draft.sections;
    await savePatientRecordTemplateDraft(
      db,
      "einfaches-ereignis",
      {
        sections: [
          {
            ...first,
            items: first.items.map((item) =>
              item.kind === "field" && item.key === "einsatz.behandelnde-person"
                ? { ...item, required: true }
                : item,
            ),
          },
          ...rest,
        ],
      },
      "admin",
    );
    await publishPatientRecordTemplate(db, "einfaches-ereignis", "admin");
    const a = await createRecord(ctx, device, { kind: "einfaches-ereignis" });
    const b = await createRecord(ctx, device, { kind: "einfaches-ereignis" });

    await expect(
      closeRecord(ctx, device, a.id, { closure: "entlassung" }),
    ).rejects.toThrow(/Pflichtfelder ausfüllen: Behandelnde Person/);
    await closeRecord(ctx, device, b.id, { closure: "ohne-patientenkontakt" });
    await saveRecordValues(ctx, device, a.id, [
      { key: "einsatz.behandelnde-person", value: "Anna", base: null },
    ]);
    await closeRecord(ctx, device, a.id, { closure: "entlassung" });
  });

  it("refuses an unknown closure", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
    });
    await expect(
      closeRecord(ctx, device, id, { closure: "weg" }),
    ).rejects.toThrow("Unbekannte Abschlussart.");
  });
});

describe("addRecordAddendum", () => {
  it("adds addenda only to a closed record, with author", async () => {
    const db = await freshDb();
    const { uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "einfaches-ereignis",
    });
    await expect(
      addRecordAddendum(ctx, device, id, "Nachtrag"),
    ).rejects.toThrow(/nur an ein abgeschlossenes/);
    await closeRecord(ctx, device, id, { closure: "entlassung" });
    await expect(addRecordAddendum(ctx, device, id, "  ")).rejects.toThrow(
      "Der Nachtrag ist leer.",
    );

    await addRecordAddendum(ctx, device, id, " Patient kam zurück, Pflaster ");

    expect((await readRecord(ctx, asDevice(device), 1))?.addenda).toEqual([
      {
        text: "Patient kam zurück, Pflaster",
        createdAt: expect.any(Date),
        createdBy: "UHS 1 · UHS-Gerät 1 · Anna",
      },
    ]);
  });
});

describe("linkRecordIncident", () => {
  it("links an open Einsatz and fills only empty fields", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const device = await uhsDevice(db, uhs1.id);
    const { id } = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    await saveRecordValues(ctx, device, id, [
      { key: "einsatz.stichwort", value: "eigenes", base: null },
    ]);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Kreislauf",
      keyword: "RD 2",
      actor: "anna",
    });

    await linkRecordIncident(ctx, device, id, incident.id);

    const record = await readRecord(ctx, asDevice(device), 1);
    expect(record?.incident?.number).toBe(1);
    expect(record?.values["einsatz.stichwort"]).toBe("eigenes");
    expect(record?.values["einsatz.einsatz"]).toBe("E 1 Kreislauf");
    await linkRecordIncident(ctx, device, id, null);
    expect((await readRecord(ctx, asDevice(device), 1))?.incident).toBeNull();
  });
});

describe("Helfer über das Fahrzeug", () => {
  async function rtwHelper(db: Db, frameOperationId: string) {
    const rtw = await deployForeignVehicleDirect(db, {
      frameOperationId,
      vehicle: {
        callSign: "RTW 1/83-1",
        vehicleType: "RTW",
        crew: { leaders: 0, subLeaders: 1, crew: 1 },
      },
      actor: "anna",
    });
    const { userId } = await aHelperAccount(db, frameOperationId, rtw.id);
    const device = async () =>
      (await accountPatientDevice(db, userId)) as PatientDevice;
    return { rtw, device };
  }

  async function alarmed(db: Db, frameOperationId: string) {
    const helper = await rtwHelper(db, frameOperationId);
    const incident = await createIncident(db, {
      frameOperationId,
      title: "Läufer gestürzt",
      keyword: "RD 1",
      actor: "anna",
    });
    await assignVehicle(db, {
      id: helper.rtw.id,
      incidentId: incident.id,
      actor: "anna",
    });
    return { ...helper, incident };
  }

  it("offers a helper only the incident its vehicle is alarmed to, a UHS every open one", async () => {
    const db = await freshDb();
    const { op, uhs1 } = await setup(db);
    const { rtw, device } = await rtwHelper(db, op.id);
    const other = await createIncident(db, {
      frameOperationId: op.id,
      title: "Anderer Einsatz",
      actor: "anna",
    });
    expect(await deviceIncidents(db, await device())).toEqual([]);
    expect(await deviceIncidents(db, await helperDevice(db, op.id))).toEqual(
      [],
    );

    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer gestürzt",
      actor: "anna",
    });
    await assignVehicle(db, {
      id: rtw.id,
      incidentId: incident.id,
      actor: "a",
    });

    expect(
      (await deviceIncidents(db, await device())).map((i) => i.title),
    ).toEqual(["Läufer gestürzt"]);
    expect(
      (await deviceIncidents(db, await uhsDevice(db, uhs1.id))).map(
        (i) => i.id,
      ),
    ).toEqual([other.id, incident.id]);
  });

  it("links a new record to the incident of the vehicle and refuses any other", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    const { device, incident } = await alarmed(db, op.id);
    const other = await createIncident(db, {
      frameOperationId: op.id,
      title: "Anderer Einsatz",
      actor: "anna",
    });
    const helper = await device();

    await expect(
      createRecord(ctx, helper, {
        kind: "patientenprotokoll",
        incidentId: other.id,
      }),
    ).rejects.toThrow("nur mit dem Einsatz seines Fahrzeugs");
    await expect(
      createRecord(ctx, await helperDevice(db, op.id), {
        kind: "patientenprotokoll",
        incidentId: incident.id,
      }),
    ).rejects.toThrow("nur mit dem Einsatz seines Fahrzeugs");

    const { id, number } = await createRecord(ctx, helper, {
      kind: "patientenprotokoll",
      incidentId: incident.id,
    });
    const detail = await readRecord(ctx, asDevice(helper), number);
    expect(detail?.incident?.id).toBe(incident.id);
    expect(detail?.holder).toBe("Max Muster (RTW 1/83-1)");
    expect((await listEntries(db, op.id)).map((e) => e.text)).toContain(
      "P 1 von Max Muster (RTW 1/83-1) aufgenommen",
    );
    await expect(linkRecordIncident(ctx, helper, id, other.id)).rejects.toThrow(
      "nur mit dem Einsatz seines Fahrzeugs",
    );
    await linkRecordIncident(ctx, helper, id, null);
  });

  it("asks to close the incident after the last record of the vehicle is closed, and closes it", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    const { device, incident, rtw } = await alarmed(db, op.id);
    const helper = await device();
    const first = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
      incidentId: incident.id,
    });
    const second = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
      incidentId: incident.id,
    });

    expect(
      await finishRecord(ctx, helper, first.id, {
        closure: "ohne-patientenkontakt",
      }),
    ).toEqual({ number: first.number, incidentToClose: null });
    const finished = await finishRecord(ctx, helper, second.id, {
      closure: "ohne-patientenkontakt",
    });
    expect(finished.incidentToClose).toMatchObject({
      id: incident.id,
      title: "Läufer gestürzt",
    });

    await closeIncidentFromDevice(ctx, helper, incident.id);

    const entries = (await listEntries(db, op.id)).map((e) => [
      e.text,
      e.author,
    ]);
    expect(entries).toContainEqual([
      "Einsatz 1 abgeschlossen: Läufer gestürzt",
      "Max Muster · RTW 1/83-1",
    ]);
    const after = await device();
    expect(after.vehicle).toEqual({
      id: rtw.id,
      callSign: "RTW 1/83-1",
      incidentId: null,
    });
    await expect(
      closeIncidentFromDevice(ctx, helper, incident.id),
    ).rejects.toThrow("kann dieses Gerät nicht abschließen");
  });

  it("counts a handover to a UHS as the end at the scene", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const { device, incident } = await alarmed(db, op.id);
    const helper = await device();
    const { id, number } = await createRecord(ctx, helper, {
      kind: "patientenprotokoll",
      incidentId: incident.id,
    });

    const finished = await finishRecord(ctx, helper, id, {
      handOverTo: uhs1.id,
    });

    expect(finished.incidentToClose?.id).toBe(incident.id);
    const uhs = await uhsDevice(db, uhs1.id);
    const detail = await readRecord(ctx, asDevice(uhs), number);
    expect(detail).toMatchObject({ status: "offen", holder: "UHS 1" });
    expect(detail?.access.write).toBe(true);
  });

  it("offers no incident to close to a UHS, to another vehicle's helper or after the vehicle moved on", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const { device, incident, rtw } = await alarmed(db, op.id);
    const helper = await device();
    const { id } = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
      incidentId: incident.id,
    });
    const uhs = await uhsDevice(db, uhs1.id);
    const fromUhs = await createRecord(ctx, uhs, {
      kind: "einfaches-ereignis",
      incidentId: incident.id,
    });
    expect(
      (
        await finishRecord(ctx, uhs, fromUhs.id, {
          closure: "ohne-patientenkontakt",
        })
      ).incidentToClose,
    ).toBeNull();

    const next = await createIncident(db, {
      frameOperationId: op.id,
      title: "Nächster",
      actor: "anna",
    });
    await assignVehicle(db, { id: rtw.id, incidentId: next.id, actor: "a" });
    expect(
      (
        await finishRecord(ctx, await device(), id, {
          closure: "ohne-patientenkontakt",
        })
      ).incidentToClose,
    ).toBeNull();
    await expect(
      closeIncidentFromDevice(ctx, await device(), incident.id),
    ).rejects.toThrow("kann dieses Gerät nicht abschließen");
  });
});

describe("listLagePatients", () => {
  it("lists the open records with incident and holder, without contents", async () => {
    const db = await freshDb();
    const { op, uhs1, ctx } = await setup(db);
    const uhs = await uhsDevice(db, uhs1.id);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer gestürzt",
      actor: "anna",
    });
    const linked = await createRecord(ctx, uhs, {
      kind: "einfaches-ereignis",
      incidentId: incident.id,
    });
    const helper = await helperDevice(db, op.id);
    await createRecord(ctx, helper, { kind: "einfaches-ereignis" });
    const closed = await createRecord(ctx, uhs, { kind: "einfaches-ereignis" });
    await closeRecord(ctx, uhs, closed.id, {
      closure: "ohne-patientenkontakt",
    });

    expect(await listLagePatients(db, op.id)).toEqual([
      {
        number: linked.number,
        incidentId: incident.id,
        holder: "UHS 1",
        createdAt: expect.any(Date),
      },
      {
        number: 2,
        incidentId: null,
        holder: holderOf(helper),
        createdAt: expect.any(Date),
      },
    ]);
    expect(await listRecordReads(db, linked.id)).toEqual([]);
  });
});
