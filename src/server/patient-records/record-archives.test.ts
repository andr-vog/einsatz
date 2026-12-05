import { createHash } from "node:crypto";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import type { AuthenticatedUser, Role } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { sealPatientData } from "./patient-crypto";
import { findPatientDevice, type PatientDevice } from "./patient-devices";
import { listRecordReads } from "./read-log";
import {
  createRecordArchives,
  listRecordArchives,
  readAllRecordArchives,
  readRecordArchive,
} from "./record-archives";
import {
  closeRecord,
  createRecord,
  type PatientContext,
  saveRecordValues,
  valueContext,
} from "./records";

const user = (role: Role): AuthenticatedUser =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    username: role === "fuehrung" ? "chef" : role,
    role,
  }) as AuthenticatedUser;

const asUser = (role: Role, frameOperationId: string) => ({
  kind: "user" as const,
  user: user(role),
  frameOperationId,
  browser: "Browser 3f9a1c2e",
});

/** Ein Rahmeneinsatz mit zwei Protokollen: P 1 abgeschlossen, P 2 offen. */
async function setup(db: Db) {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const ctx: PatientContext = testPatientContext(db);
  const token = await signInUhsDevice(db, await aUhs(db, op.id));
  const device = (await findPatientDevice(db, token)) as PatientDevice;
  const first = await createRecord(ctx, device, { kind: "einfaches-ereignis" });
  await saveRecordValues(ctx, device, first.id, [
    { key: "befund.notfallsituation", value: "Pflaster", base: null },
  ]);
  await closeRecord(ctx, device, first.id, { closure: "entlassung" });
  await createRecord(ctx, device, { kind: "kleines-protokoll" });
  return { op, ctx };
}

async function textOf(pdf: Buffer): Promise<string> {
  const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
  const texts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent();
    texts.push(items.map((item) => ("str" in item ? item.str : "")).join(" "));
  }
  return texts.join(" ").replace(/\s+/g, " ");
}

describe("createRecordArchives", () => {
  it("refuses while the Rahmeneinsatz is running", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    await expect(createRecordArchives(ctx, op.id, "chef")).rejects.toThrow(
      /erst nach dem Ende des Rahmeneinsatzes/,
    );
  });

  it("makes one encrypted PDF/A per record once the Rahmeneinsatz is closed, once, and notes it without contents", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    await closeFrameOperation(db, op.id, "chef");

    expect(await createRecordArchives(ctx, op.id, "chef")).toBe(2);
    expect(await createRecordArchives(ctx, op.id, "chef")).toBe(0);

    const { rows } = await db.query<{ pdf: string }>(
      "SELECT pdf FROM patient.record_archives",
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.pdf).toMatch(/^pp1:/);

    const archives = await listRecordArchives(db, op.id);
    expect(archives.map((a) => a.number)).toEqual([1, 2]);
    const log = (await listLogEntries(db, op.id)).filter(
      (e) => e.kind === "patientenprotokolle-abgelegt",
    );
    expect(log.map((e) => e.text)).toEqual([
      "2 Patientenprotokolle als PDF/A abgelegt",
    ]);
    expect(log[0].actor).toBe("chef");
  });

  it("notes a failure in the technisches Einsatzprotokoll and keeps what was made", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    await closeFrameOperation(db, op.id, "chef");
    await ctx.keys.destroy(op.id);

    await expect(createRecordArchives(ctx, op.id, "chef")).rejects.toThrow();
    const failure = (await listLogEntries(db, op.id)).find(
      (e) => e.kind === "patientenablage-fehlgeschlagen",
    );
    expect(failure?.text).toMatch(/fehlt: P 1\b/);
  });
  it("archives the other records when one cannot be rendered, and says which failed", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const ctx: PatientContext = testPatientContext(db);
    const token = await signInUhsDevice(db, await aUhs(db, op.id));
    const device = (await findPatientDevice(db, token)) as PatientDevice;
    const broken = await createRecord(ctx, device, {
      kind: "patientenprotokoll",
    });
    // Ein Wert, wie ihn die Prüfung vor dem Speichern heute abweist.
    await db.query(
      `INSERT INTO patient.record_values (id, record_id, key, value, changed_by, device)
       VALUES (gen_random_uuid(), $1, 'xabcde', $2, 'alt', 'alt')`,
      [
        broken.id,
        await sealPatientData(
          ctx.keys,
          op.id,
          JSON.stringify({
            assessments: [
              {
                id: "a",
                at: "2026-12-05T10:00:00Z",
                findings: { "x-blutung": "arteriell" },
              },
            ],
          }),
          valueContext(broken.id, "xabcde"),
        ),
      ],
    );
    await createRecord(ctx, device, { kind: "einfaches-ereignis" });
    await closeFrameOperation(db, op.id, "chef");

    await expect(createRecordArchives(ctx, op.id, "chef")).rejects.toThrow(
      /P 1/,
    );
    expect((await listRecordArchives(db, op.id)).map((a) => a.number)).toEqual([
      2,
    ]);
    const log = await listLogEntries(db, op.id);
    expect(
      log.find((e) => e.kind === "patientenablage-fehlgeschlagen")?.text,
    ).toBe(
      "PDF/A der Patientenprotokolle unvollständig (1 von 2 erzeugt, fehlt: P 1)",
    );
    expect(
      log.find((e) => e.kind === "patientenprotokolle-abgelegt")?.text,
    ).toBe("1 Patientenprotokolle als PDF/A abgelegt");
  });
});

describe("readRecordArchive", () => {
  it("gives the PDF/A to Führung and Admin after the end, logs the read, and refuses Mitarbeit", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    expect(await readRecordArchive(ctx, asUser("fuehrung", op.id), 1)).toBe(
      null,
    );
    await closeFrameOperation(db, op.id, "chef");
    await createRecordArchives(ctx, op.id, "chef");

    const archive = await readRecordArchive(ctx, asUser("fuehrung", op.id), 1);
    expect(archive).not.toBeNull();
    if (!archive) return;
    expect(archive.sha256).toBe(
      createHash("sha256").update(archive.pdf).digest("hex"),
    );
    expect(archive.pdf.subarray(0, 8).toString()).toBe("%PDF-1.7");
    const text = await textOf(archive.pdf);
    expect(text).toContain("Einfaches Ereignis P 1");
    expect(text).toContain("Pflaster");
    expect(archive.fileName).toBe("Stadtlauf - P 1.pdf");

    expect(
      await readRecordArchive(ctx, asUser("admin", op.id), 2),
    ).not.toBeNull();
    expect(await readRecordArchive(ctx, asUser("mitarbeit", op.id), 1)).toBe(
      null,
    );
    expect(await readRecordArchive(ctx, asUser("fuehrung", op.id), 9)).toBe(
      null,
    );

    const [first] = await listRecordArchives(db, op.id);
    const reads = await listRecordReads(db, first.recordId);
    expect(reads.map((r) => [r.reader, r.device])).toEqual([
      ["chef", "Browser 3f9a1c2e"],
    ]);
  });

  it("reads all PDF/A of the Rahmeneinsatz for the Ablage, logging each", async () => {
    const db = await freshDb();
    const { op, ctx } = await setup(db);
    await closeFrameOperation(db, op.id, "chef");
    await createRecordArchives(ctx, op.id, "chef");

    expect(await readAllRecordArchives(ctx, asUser("mitarbeit", op.id))).toBe(
      null,
    );
    const all = await readAllRecordArchives(ctx, asUser("admin", op.id));
    expect(all?.map((a) => a.fileName)).toEqual([
      "Stadtlauf - P 1.pdf",
      "Stadtlauf - P 2.pdf",
    ]);
    for (const archive of await listRecordArchives(db, op.id)) {
      expect(await listRecordReads(db, archive.recordId)).toHaveLength(1);
    }
  });
});
