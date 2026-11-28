import { describe, expect, it } from "vitest";
import { freshDb } from "@/test/db";
import {
  appendSystemLogEntry,
  listSystemLogEntries,
  listSystemLogPage,
  type SystemLogKind,
} from "./system-log";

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

describe("listSystemLogPage", () => {
  async function seed(kinds: SystemLogKind[]) {
    const db = await freshDb();
    for (const [i, kind] of kinds.entries()) {
      await appendSystemLogEntry(db, { kind, actor: null, text: `#${i}` });
    }
    return db;
  }

  it("pages backwards from the newest entry, saying whether there are older ones", async () => {
    const db = await seed(Array(5).fill("fahrzeug-geändert"));

    const first = await listSystemLogPage(db, { category: "alle", limit: 2 });
    expect(first.entries.map((e) => e.text)).toEqual(["#4", "#3"]);
    expect(first.hasMore).toBe(true);

    const second = await listSystemLogPage(db, {
      category: "alle",
      limit: 2,
      beforeId: first.entries[1].id,
    });
    expect(second.entries.map((e) => e.text)).toEqual(["#2", "#1"]);

    const last = await listSystemLogPage(db, {
      category: "alle",
      limit: 2,
      beforeId: second.entries[1].id,
    });
    expect(last.entries.map((e) => e.text)).toEqual(["#0"]);
    expect(last.hasMore).toBe(false);
  });

  it.each([
    ["anmeldungen", ["#0", "#3"]],
    ["nutzerkonten", ["#1", "#4"]],
    ["stammdaten", ["#2", "#5"]],
  ] as const)(
    "shows only the kind of entries asked for: %s",
    async (category, texts) => {
      const db = await seed([
        "anmeldung-erfolgreich",
        "nutzer-angelegt",
        "fahrzeug-angelegt",
        "anmeldung-fehlgeschlagen",
        "nutzer-deaktiviert",
        "gliederung-geändert",
      ]);
      const page = await listSystemLogPage(db, { category, limit: 10 });
      expect(page.entries.map((e) => e.text).toReversed()).toEqual(texts);
    },
  );

  it("finds nothing older than an unknown entry", async () => {
    const db = await seed(["fahrzeug-geändert"]);
    expect(
      await listSystemLogPage(db, {
        category: "alle",
        beforeId: "00000000-0000-0000-0000-000000000099",
      }),
    ).toEqual({ entries: [], hasMore: false });
  });
});
