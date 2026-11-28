import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import { appendSystemLogEntry, listSystemLogEntries } from "./system-log";

describe("system log", () => {
  it("records an event with time, kind, actor and text", async () => {
    const db = await freshDb();
    const before = Date.now();

    const entry = await appendSystemLogEntry(db, {
      kind: "fahrzeug-angelegt",
      actor: "admin",
      text: "Fahrzeug „Rotkreuz Musterstadt 83/1“ angelegt",
    });

    expect(entry).toMatchObject({
      kind: "fahrzeug-angelegt",
      actor: "admin",
      text: "Fahrzeug „Rotkreuz Musterstadt 83/1“ angelegt",
    });
    expect(entry.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(await listSystemLogEntries(db)).toEqual([entry]);
  });

  it("lists the newest entry first", async () => {
    const db = await freshDb();
    for (const text of ["erster", "zweiter", "dritter"]) {
      await appendSystemLogEntry(db, {
        kind: "fahrzeug-geändert",
        actor: null,
        text,
      });
    }
    const texts = (await listSystemLogEntries(db)).map((e) => e.text);
    expect(texts).toEqual(["dritter", "zweiter", "erster"]);
  });

  it("refuses to change, delete or empty it, even directly in the database", async () => {
    const db = await freshDb();
    const entry = await appendSystemLogEntry(db, {
      kind: "fahrzeug-angelegt",
      actor: "admin",
      text: "angelegt",
    });

    for (const sql of [
      "UPDATE system_log SET text = 'anders'",
      "DELETE FROM system_log",
      "TRUNCATE system_log",
    ]) {
      await expect(db.query(sql)).rejects.toThrow(/nicht änderbar/);
    }
    expect(await listSystemLogEntries(db)).toEqual([entry]);
  });

  it("rejects an unknown kind", async () => {
    const db = await freshDb();
    await expect(
      appendSystemLogEntry(db, {
        kind: "unbekannt" as never,
        actor: null,
        text: "x",
      }),
    ).rejects.toThrow();
  });
});
