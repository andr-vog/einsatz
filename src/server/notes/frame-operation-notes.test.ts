import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import { freshDb } from "@/test/db";
import { getNote, NOTE_MAX, saveNote } from "./frame-operation-notes";

async function setUp(db: Db) {
  const op = await insertFrameOperation(db, {
    name: "Marathon",
    description: null,
  });
  return op.id;
}

describe("frame operation notes", () => {
  it("has no note until one is saved", async () => {
    const db = await freshDb();
    expect(await getNote(db, await setUp(db))).toBeNull();
  });

  it("saves the trimmed text with who and when, and logs it technically", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const journalBefore = (await listEntries(db, op)).length;

    await saveNote(db, {
      frameOperationId: op,
      text: "  Kanal 1: Führung ",
      actor: "anna",
    });

    expect(await getNote(db, op)).toMatchObject({
      text: "Kanal 1: Führung",
      updatedBy: "anna",
    });
    expect((await getNote(db, op))?.updatedAt).toBeInstanceOf(Date);
    expect(
      (await listLogEntries(db, op)).map((e) => [e.kind, e.text, e.actor]),
    ).toContainEqual([
      "notiz-geändert",
      "Notiz geändert: Kanal 1: Führung",
      "anna",
    ]);
    expect(await listEntries(db, op)).toHaveLength(journalBefore);
  });

  it("replaces the text, logs an emptied note, and skips an unchanged one", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await saveNote(db, { frameOperationId: op, text: "A", actor: "anna" });
    await saveNote(db, { frameOperationId: op, text: "A ", actor: "ben" });
    await saveNote(db, { frameOperationId: op, text: " ", actor: "ben" });

    expect(await getNote(db, op)).toMatchObject({ text: "", updatedBy: "ben" });
    expect(
      (await listLogEntries(db, op))
        .filter((e) => e.kind === "notiz-geändert")
        .map((e) => e.text),
    ).toEqual(["Notiz geändert: A", "Notiz geleert"]);
  });

  it("rejects a too long text and an unknown Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await expect(
      saveNote(db, {
        frameOperationId: op,
        text: "x".repeat(NOTE_MAX + 1),
        actor: "anna",
      }),
    ).rejects.toThrow(`Die Notiz darf höchstens ${NOTE_MAX} Zeichen haben.`);
    await expect(
      saveNote(db, {
        frameOperationId: "00000000-0000-4000-8000-000000000000",
        text: "A",
        actor: "anna",
      }),
    ).rejects.toThrow("Rahmeneinsatz nicht gefunden.");
  });

  it("takes no change once the Rahmeneinsatz is closed, not even in the database", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await setFrameOperationStatus(db, op, "closed");
    await expect(
      saveNote(db, { frameOperationId: op, text: "A", actor: "anna" }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });
});
