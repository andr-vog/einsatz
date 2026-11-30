import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import { createSection, listSections, renameSection } from "./sections";

async function setUp(db: Db) {
  const op = await insertFrameOperation(db, {
    name: "Marathon",
    description: null,
  });
  return op.id;
}

const logTexts = async (db: Db, op: string) =>
  (await listLogEntries(db, op)).map((e) => [e.kind, e.text, e.actor]);

describe("createSection", () => {
  it("stores the trimmed name and logs it technically, not in the ETB", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const journalBefore = (await listEntries(db, op)).length;

    const section = await createSection(db, {
      frameOperationId: op,
      name: "  Nord ",
      actor: "anna",
    });

    expect(section).toMatchObject({ frameOperationId: op, name: "Nord" });
    expect(await logTexts(db, op)).toContainEqual([
      "abschnitt-angelegt",
      "Abschnitt „Nord“ angelegt",
      "anna",
    ]);
    expect(await listEntries(db, op)).toHaveLength(journalBefore);
  });

  it("refuses a blank name", async () => {
    const db = await freshDb();
    const op = await setUp(db);

    await expect(
      createSection(db, { frameOperationId: op, name: "  ", actor: "anna" }),
    ).rejects.toThrow("Der Name darf nicht leer sein.");
    expect(await listSections(db, op)).toEqual([]);
  });

  it("keeps the name unique per Rahmeneinsatz regardless of case", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    await createSection(db, { frameOperationId: op, name: "Nord", actor: "a" });

    await expect(
      createSection(db, { frameOperationId: op, name: "NORD", actor: "a" }),
    ).rejects.toThrow(
      new ValidationError("Einen Abschnitt mit diesem Namen gibt es schon."),
    );
    await expect(
      createSection(db, { frameOperationId: other, name: "Nord", actor: "a" }),
    ).resolves.toMatchObject({ name: "Nord" });
  });

  it("refuses a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await setFrameOperationStatus(db, op, "closed");

    await expect(
      createSection(db, { frameOperationId: op, name: "Nord", actor: "a" }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });
});

describe("renameSection", () => {
  it("renames and logs old and new name", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const section = await createSection(db, {
      frameOperationId: op,
      name: "Nord",
      actor: "anna",
    });

    const renamed = await renameSection(db, {
      id: section.id,
      name: " Nordost ",
      actor: "ben",
    });

    expect(renamed).toMatchObject({ id: section.id, name: "Nordost" });
    expect(await logTexts(db, op)).toContainEqual([
      "abschnitt-umbenannt",
      "Abschnitt „Nord“ umbenannt in „Nordost“",
      "ben",
    ]);
  });

  it("logs nothing when the name stays, but takes a change of case", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const section = await createSection(db, {
      frameOperationId: op,
      name: "Nord",
      actor: "anna",
    });

    await renameSection(db, { id: section.id, name: "Nord ", actor: "ben" });
    expect(
      (await logTexts(db, op)).filter(([k]) => k === "abschnitt-umbenannt"),
    ).toEqual([]);

    await expect(
      renameSection(db, { id: section.id, name: "NORD", actor: "ben" }),
    ).resolves.toMatchObject({ name: "NORD" });
  });

  it("refuses the name of another Abschnitt, an unknown one and a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const nord = await createSection(db, {
      frameOperationId: op,
      name: "Nord",
      actor: "a",
    });
    await createSection(db, { frameOperationId: op, name: "Süd", actor: "a" });

    await expect(
      renameSection(db, { id: nord.id, name: "süd", actor: "a" }),
    ).rejects.toThrow("Einen Abschnitt mit diesem Namen gibt es schon.");
    await expect(
      renameSection(db, {
        id: "00000000-0000-4000-8000-000000000000",
        name: "West",
        actor: "a",
      }),
    ).rejects.toThrow("Abschnitt nicht gefunden.");
    await setFrameOperationStatus(db, op, "closed");
    await expect(
      renameSection(db, { id: nord.id, name: "West", actor: "a" }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });
});

describe("listSections", () => {
  it("lists the Abschnitte of one Rahmeneinsatz by name", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    const other = await setUp(db);
    await createSection(db, { frameOperationId: op, name: "süd", actor: "a" });
    await createSection(db, { frameOperationId: op, name: "Nord", actor: "a" });
    await createSection(db, { frameOperationId: other, name: "X", actor: "a" });

    expect((await listSections(db, op)).map((s) => s.name)).toEqual([
      "Nord",
      "süd",
    ]);
  });
});

describe("the sections table", () => {
  it("cannot be deleted from", async () => {
    const db = await freshDb();
    const op = await setUp(db);
    await createSection(db, { frameOperationId: op, name: "Nord", actor: "a" });

    await expect(db.query("DELETE FROM sections")).rejects.toThrow(
      /nicht löschen/,
    );
    await expect(db.query("TRUNCATE sections CASCADE")).rejects.toThrow(
      /nicht löschen/,
    );
  });
});

describe("Abschnitte in a Rahmeneinsatz in Vorbereitung", () => {
  it("can be created and renamed", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

    const section = await createSection(db, {
      frameOperationId: op.id,
      name: "Nord",
      actor: "anna",
    });
    await renameSection(db, { id: section.id, name: "Süd", actor: "anna" });

    expect((await listSections(db, op.id)).map((s) => s.name)).toEqual(["Süd"]);
    expect(await listEntries(db, op.id)).toEqual([]);
  });
});
