import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { appendLateEntry } from "@/test/late-entry";
import * as archivePdf from "./archive-pdf";
import {
  archiveFileName,
  archiveVersionName,
  createArchive,
  getArchiveInfo,
  readArchivePdf,
} from "./archives";

afterEach(() => {
  vi.restoreAllMocks();
});

async function closed(db: Db) {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  await closeFrameOperation(db, op.id, "chef");
  return op;
}

describe("createArchive", () => {
  it("stores the PDF with its SHA-256 and notes both in the technisches Einsatzprotokoll", async () => {
    const db = await freshDb();
    const op = await closed(db);

    const info = await createArchive(db, op.id, "chef");

    const stored = await readArchivePdf(db, op.id);
    expect(stored?.pdf.subarray(0, 8).toString()).toBe("%PDF-1.7");
    const sha256 = createHash("sha256")
      .update(stored?.pdf ?? "")
      .digest("hex");
    expect(info).toMatchObject({
      createdBy: "chef",
      sha256,
      size: stored?.pdf.length,
    });
    expect(stored?.sha256).toBe(sha256);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "archiv-erzeugt",
      actor: "chef",
      text: `Archiv erzeugt (PDF/A-2b, ${stored?.pdf.length} Bytes, SHA-256 ${sha256})`,
    });
  });

  it("makes the archive exactly once: a second call returns the first", async () => {
    const db = await freshDb();
    const op = await closed(db);
    const first = await createArchive(db, op.id, "chef");

    const second = await createArchive(db, op.id, "anna");

    expect(second).toEqual(first);
    expect(
      (await listLogEntries(db, op.id)).filter(
        (e) => e.kind === "archiv-erzeugt",
      ),
    ).toHaveLength(1);
  });

  it("makes a further version after an entry arrived late, keeping the first", async () => {
    const db = await freshDb();
    const op = await closed(db);
    const first = await createArchive(db, op.id, "chef");
    expect(first).toMatchObject({ version: 1, outdated: false });

    await appendLateEntry(db, op.id);
    expect(await getArchiveInfo(db, op.id)).toMatchObject({
      version: 1,
      outdated: true,
    });
    const second = await createArchive(db, op.id, "anna");

    expect(second).toMatchObject({ version: 2, outdated: false });
    expect(second.sha256).not.toBe(first.sha256);
    expect((await readArchivePdf(db, op.id))?.sha256).toBe(second.sha256);
    expect((await readArchivePdf(db, op.id, 1))?.sha256).toBe(first.sha256);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "archiv-erzeugt",
      actor: "anna",
      text: expect.stringMatching(
        /^Archiv neu erzeugt, Fassung 2 nach Nachtrag \(PDF\/A-2b, /,
      ),
    });
    expect(await createArchive(db, op.id, "anna")).toEqual(second);
  });

  it("ends with an archive holding both of two late entries that arrive while it is made", async () => {
    const db = await freshDb();
    const op = await closed(db);
    await createArchive(db, op.id, "chef");
    await appendLateEntry(db, op.id, "anna");
    const render = archivePdf.renderArchivePdf;
    const gates: (() => void)[] = [];
    vi.spyOn(archivePdf, "renderArchivePdf").mockImplementation(
      async (...args) => {
        if (gates.length < 2) {
          await new Promise<void>((resolve) => gates.push(resolve));
        }
        return render(...args);
      },
    );
    const wait = async (n: number) => {
      while (gates.length < n) await new Promise((r) => setTimeout(r, 5));
    };

    // A erzeugt für den ersten Nachtrag, B kommt dazwischen und erzeugt auch;
    // A wird zuerst fertig.
    const forAnna = createArchive(db, op.id, "anna");
    await wait(1);
    await appendLateEntry(db, op.id, "ben");
    const forBen = createArchive(db, op.id, "ben");
    await wait(2);
    gates[0]();
    await forAnna;
    gates[1]();
    await forBen;

    const latest = await getArchiveInfo(db, op.id);
    expect(latest?.outdated).toBe(false);
    expect(latest?.version).toBeGreaterThan(2);
  });

  it("notes a failed PDF in the Protokoll, stores nothing and can be repeated", async () => {
    const db = await freshDb();
    const op = await closed(db);
    vi.spyOn(archivePdf, "renderArchivePdf").mockRejectedValueOnce(
      new Error("kaputt"),
    );

    await expect(createArchive(db, op.id, "chef")).rejects.toThrow("kaputt");

    expect(await getArchiveInfo(db, op.id)).toBeNull();
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "archiv-fehlgeschlagen",
      actor: "chef",
    });
    await createArchive(db, op.id, "chef");
    expect(await getArchiveInfo(db, op.id)).not.toBeNull();
  });

  it("refuses an active Rahmeneinsatz without noting a failure", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Läuft" });

    await expect(createArchive(db, op.id, "chef")).rejects.toThrow(
      ValidationError,
    );
    expect(
      (await listLogEntries(db, op.id)).some((e) =>
        e.kind.startsWith("archiv-"),
      ),
    ).toBe(false);
  });

  it("cannot be changed or deleted, even beside the application", async () => {
    const db = await freshDb();
    const op = await closed(db);
    await createArchive(db, op.id, "chef");

    for (const sql of [
      "UPDATE frame_operation_archives SET sha256 = repeat('0', 64)",
      "DELETE FROM frame_operation_archives",
      "TRUNCATE frame_operation_archives",
    ]) {
      await expect(db.query(sql)).rejects.toThrow(
        "Das Archiv eines Rahmeneinsatzes ist nicht änderbar.",
      );
    }
  });
});

describe("readArchivePdf", () => {
  it("finds nothing before there is an archive", async () => {
    const db = await freshDb();
    const op = await closed(db);
    expect(await readArchivePdf(db, op.id)).toBeNull();
  });

  it("says in the same answer whether a late entry came after that version", async () => {
    const db = await freshDb();
    const op = await closed(db);
    await createArchive(db, op.id, "chef");
    expect(await readArchivePdf(db, op.id)).toMatchObject({
      version: 1,
      outdated: false,
    });

    await appendLateEntry(db, op.id);
    expect(await readArchivePdf(db, op.id)).toMatchObject({
      version: 1,
      outdated: true,
    });
    await createArchive(db, op.id, "chef");
    expect(await readArchivePdf(db, op.id)).toMatchObject({
      version: 2,
      outdated: false,
    });
    expect(await readArchivePdf(db, op.id, 1)).toMatchObject({
      outdated: true,
    });
  });
});

describe("archiveVersionName", () => {
  it("always names the version, and a missing late entry", () => {
    expect(
      archiveVersionName({ name: "Stadtlauf", version: 1, outdated: false }),
    ).toBe("Stadtlauf (Fassung 1)");
    expect(
      archiveVersionName({ name: "Stadtlauf", version: 2, outdated: true }),
    ).toBe("Stadtlauf (Fassung 2, ohne letzten Nachtrag)");
  });
});

describe("archiveFileName", () => {
  it.each([
    ["Stadtlauf 2026", "Stadtlauf 2026 - Archiv.pdf"],
    ["Übung „Nord“", "Ubung Nord - Archiv.pdf"],
    ['a"b\r\nContent-Type: x', "abContent-Type x - Archiv.pdf"],
    ["„“", "Rahmeneinsatz - Archiv.pdf"],
  ])("makes %j a safe ASCII file name", (name, expected) => {
    expect(archiveFileName(name)).toBe(expected);
  });
});
