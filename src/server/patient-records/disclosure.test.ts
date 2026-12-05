import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import type { AuthenticatedUser, Role } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { disclosurePdf, findPatientRecords } from "./disclosure";
import { findPatientDevice, type PatientDevice } from "./patient-devices";
import { listRecordReads } from "./read-log";
import { createRecord, type PatientContext, saveRecordValues } from "./records";

const user = (role: Role): AuthenticatedUser =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    username: role === "fuehrung" ? "chef" : role,
    role,
  }) as AuthenticatedUser;

const viewer = (role: Role) => ({
  user: user(role),
  browser: "Browser 3f9a1c2e",
});

/** Ein Rahmeneinsatz mit Protokollen der genannten Patienten. */
async function withPatients(
  db: Db,
  ctx: PatientContext,
  name: string,
  patients: Record<string, string>[],
) {
  const op = await createFrameOperation(db, { name });
  const device = (await findPatientDevice(
    db,
    await signInUhsDevice(db, await aUhs(db, op.id)),
  )) as PatientDevice;
  const ids: string[] = [];
  for (const values of patients) {
    const { id } = await createRecord(ctx, device, {
      kind: "kleines-protokoll",
    });
    await saveRecordValues(
      ctx,
      device,
      id,
      Object.entries(values).map(([key, value]) => ({
        key: `personalien.${key}`,
        value,
        base: null,
      })),
    );
    ids.push(id);
  }
  return { op, ids };
}

describe("findPatientRecords", () => {
  it("finds the records of a patient across Rahmeneinsätze by surname, ignoring case and accents, narrowed by first name and birth date", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    const lauf = await withPatients(db, ctx, "Stadtlauf", [
      { vorname: "Max", nachname: "Müller", geburtsdatum: "1980-12-05" },
      { vorname: "Erika", nachname: "Müller", geburtsdatum: "1975-01-01" },
      { vorname: "Max", nachname: "Maier" },
    ]);
    const fest = await withPatients(db, ctx, "Stadtfest", [
      { vorname: "max", nachname: " MULLER " },
    ]);

    const hits = await findPatientRecords(ctx, viewer("fuehrung"), {
      nachname: "müller",
    });
    expect(
      hits.map((h) => [h.frameOperationName, h.number, h.name, h.birthDate]),
    ).toEqual([
      ["Stadtfest", 1, "max MULLER", null],
      ["Stadtlauf", 1, "Max Müller", "1980-12-05"],
      ["Stadtlauf", 2, "Erika Müller", "1975-01-01"],
    ]);
    expect(hits[0].frameOperationId).toBe(fest.op.id);

    expect(
      (
        await findPatientRecords(ctx, viewer("fuehrung"), {
          nachname: "Müller",
          vorname: "Max",
          geburtsdatum: "1980-12-05",
        })
      ).map((h) => h.number),
    ).toEqual([1]);
    // Jeder angezeigte Treffer ist ein Lesezugriff, die anderen nicht.
    expect(await listRecordReads(db, lauf.ids[0])).toHaveLength(1);
    expect(await listRecordReads(db, lauf.ids[2])).toEqual([]);
  });

  it("notes each search in the Systemprotokoll without the name searched for", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    await withPatients(db, ctx, "Stadtlauf", [{ nachname: "Müller" }]);

    await findPatientRecords(ctx, viewer("fuehrung"), { nachname: "Müller" });

    const [entry] = await listSystemLogEntries(db);
    expect(entry).toMatchObject({
      kind: "patientenauskunft",
      actor: "chef",
      text: "Auskunft: Patientenprotokolle gesucht, 1 Treffer",
    });
    expect(entry.text).not.toContain("Müller");
  });

  it("searches an admin only Rahmeneinsätze that have ended, and refuses Mitarbeit", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    const running = await withPatients(db, ctx, "Läuft", [
      { nachname: "Müller" },
    ]);
    const ended = await withPatients(db, ctx, "Beendet", [
      { nachname: "Müller" },
    ]);
    await closeFrameOperation(db, ended.op.id, "chef");

    expect(
      (
        await findPatientRecords(ctx, viewer("admin"), { nachname: "Müller" })
      ).map((h) => h.frameOperationId),
    ).toEqual([ended.op.id]);
    expect(await listRecordReads(db, running.ids[0])).toEqual([]);
    await expect(
      findPatientRecords(ctx, viewer("mitarbeit"), { nachname: "Müller" }),
    ).rejects.toThrow(/Admin und Führung/);
  });

  it("needs a surname of at least two letters", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    for (const nachname of ["", " M ", 7]) {
      await expect(
        findPatientRecords(ctx, viewer("fuehrung"), { nachname } as never),
      ).rejects.toThrow(/Nachname/);
    }
    await expect(
      findPatientRecords(ctx, viewer("fuehrung"), {
        nachname: "Müller",
        geburtsdatum: "5.12.1980",
      }),
    ).rejects.toThrow(/Geburtsdatum/);
  });
});

describe("disclosurePdf", () => {
  it("makes the Auskunft as PDF with the record and every read, itself a read", async () => {
    const db = await freshDb();
    const ctx = testPatientContext(db);
    const { op, ids } = await withPatients(db, ctx, "Stadtlauf", [
      { vorname: "Max", nachname: "Müller" },
    ]);
    await findPatientRecords(ctx, viewer("fuehrung"), { nachname: "Müller" });

    const result = await disclosurePdf(ctx, viewer("fuehrung"), op.id, 1);
    expect(result?.fileName).toBe("Auskunft Stadtlauf - P 1.pdf");
    const doc = await getDocument({ data: new Uint8Array(result?.pdf ?? []) })
      .promise;
    let text = "";
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent();
      text += items.map((item) => ("str" in item ? item.str : "")).join(" ");
    }
    expect(text).toContain("Auskunft");
    expect(text).toContain("Müller");
    expect(text).toContain("Lesezugriffe");
    expect(text).toContain("Browser 3f9a1c2e");
    expect(await listRecordReads(db, ids[0])).toHaveLength(1);

    expect(await disclosurePdf(ctx, viewer("admin"), op.id, 1)).toBeNull();
    expect(await disclosurePdf(ctx, viewer("fuehrung"), op.id, 2)).toBeNull();
  });
});
