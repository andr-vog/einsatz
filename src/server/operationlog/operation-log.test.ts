import { describe, expect, it } from "vitest";
import { insertOperation } from "@/server/operations/operations";
import { freshDb } from "@/test/db";
import { appendLogEntry, listLogEntries } from "./operation-log";

async function anOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertOperation(db, { name: "Hochwasser", description: null });
}

describe("operation log", () => {
  it("records an event with time, kind, actor and text", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    const before = Date.now();

    const entry = await appendLogEntry(db, {
      operationId: op.id,
      kind: "traccar-zugeordnet",
      actor: "einsatzleitung",
      text: "Traccar-Gerät zugeordnet",
    });

    expect(entry).toMatchObject({
      operationId: op.id,
      kind: "traccar-zugeordnet",
      actor: "einsatzleitung",
      text: "Traccar-Gerät zugeordnet",
    });
    expect(entry.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(await listLogEntries(db, op.id)).toEqual([entry]);
  });

  it("lists entries oldest first", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    for (const text of ["erster", "zweiter", "dritter"]) {
      await appendLogEntry(db, {
        operationId: op.id,
        kind: "traccar-zugeordnet",
        actor: null,
        text,
      });
    }
    const texts = (await listLogEntries(db, op.id)).map((e) => e.text);
    expect(texts).toEqual(["erster", "zweiter", "dritter"]);
  });

  it("keeps the entries of each Einsatz apart", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    const other = await anOperation(db);
    await appendLogEntry(db, {
      operationId: other.id,
      kind: "traccar-zugeordnet",
      actor: null,
      text: "anderer Einsatz",
    });
    expect(await listLogEntries(db, op.id)).toEqual([]);
  });

  it("refuses to change an entry, even directly in the database", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    const entry = await appendLogEntry(db, {
      operationId: op.id,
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

  it("no longer cascades from its Einsatz", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ action: string }>(
      `SELECT confdeltype AS action FROM pg_constraint
        WHERE conrelid = 'frame_operation_log'::regclass AND contype = 'f'`,
    );
    expect(rows).toEqual([{ action: "r" }]);
  });

  it("rejects an unknown kind", async () => {
    const db = await freshDb();
    const op = await anOperation(db);
    await expect(
      appendLogEntry(db, {
        operationId: op.id,
        kind: "unbekannt" as never,
        actor: null,
        text: "x",
      }),
    ).rejects.toThrow();
  });
});
