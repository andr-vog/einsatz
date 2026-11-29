import { describe, expect, it } from "vitest";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { freshDb } from "@/test/db";
import { appendLogEntry, listLogEntries } from "./frame-operation-log";

async function aFrameOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

describe("frame operation log", () => {
  it("records an event with time, kind, actor and text", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const before = Date.now();

    const entry = await appendLogEntry(db, {
      frameOperationId: op.id,
      kind: "traccar-zugeordnet",
      actor: "einsatzleitung",
      text: "Traccar-Gerät zugeordnet",
    });

    expect(entry).toMatchObject({
      frameOperationId: op.id,
      kind: "traccar-zugeordnet",
      actor: "einsatzleitung",
      text: "Traccar-Gerät zugeordnet",
    });
    expect(entry.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(await listLogEntries(db, op.id)).toEqual([entry]);
  });

  it("lists entries oldest first", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    for (const text of ["erster", "zweiter", "dritter"]) {
      await appendLogEntry(db, {
        frameOperationId: op.id,
        kind: "traccar-zugeordnet",
        actor: null,
        text,
      });
    }
    const texts = (await listLogEntries(db, op.id)).map((e) => e.text);
    expect(texts).toEqual(["erster", "zweiter", "dritter"]);
  });

  it("keeps the entries of each Rahmeneinsatz apart", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    await appendLogEntry(db, {
      frameOperationId: other.id,
      kind: "traccar-zugeordnet",
      actor: null,
      text: "anderer Rahmeneinsatz",
    });
    expect(await listLogEntries(db, op.id)).toEqual([]);
  });

  it("refuses to change an entry, even directly in the database", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const entry = await appendLogEntry(db, {
      frameOperationId: op.id,
      kind: "traccar-zugeordnet",
      actor: "einsatzleitung",
      text: "Traccar-Gerät zugeordnet",
    });

    await expect(
      db.query("UPDATE frame_operation_log SET text = 'anders' WHERE id = $1", [
        entry.id,
      ]),
    ).rejects.toThrow(/nicht änderbar/);
    await expect(
      db.query("DELETE FROM frame_operation_log WHERE id = $1", [entry.id]),
    ).rejects.toThrow(/nicht änderbar/);
    expect(await listLogEntries(db, op.id)).toEqual([entry]);
  });

  it("no longer cascades from its Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ action: string }>(
      `SELECT confdeltype AS action FROM pg_constraint
        WHERE conrelid = 'frame_operation_log'::regclass AND contype = 'f'`,
    );
    expect(rows).toEqual([{ action: "r" }]);
  });

  it("rejects an unknown kind", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await expect(
      appendLogEntry(db, {
        frameOperationId: op.id,
        kind: "unbekannt" as never,
        actor: null,
        text: "x",
      }),
    ).rejects.toThrow();
  });
});
