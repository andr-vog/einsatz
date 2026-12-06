import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import {
  createUhsSection,
  listUhsSections,
  listUhsSectionTemplates,
  moveUhsSection,
  readUhsSectionInput,
  retireUhsSection,
  saveUhsSectionTemplates,
  updateUhsSection,
} from "./uhs-sections";

async function setup(db: Db) {
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const uhs = await createStation(db, {
    frameOperationId: op.id,
    name: "UHS 1",
    kind: "uhs",
    author: "anna",
  });
  return { op, uhs };
}

const names = async (db: Db, frameOperationId: string) =>
  (await listUhsSections(db, frameOperationId)).map((s) => s.name);

const free = async () => false;

describe("readUhsSectionInput", () => {
  it("trims the name and accepts empty places and color", () => {
    expect(readUhsSectionInput({ name: "  Sichtung " })).toEqual({
      name: "Sichtung",
      places: null,
      color: null,
    });
  });

  it("rejects an empty name, bad places and unknown colors", () => {
    expect(() => readUhsSectionInput({ name: " " })).toThrow(/Namen/);
    expect(() => readUhsSectionInput({ name: "A", places: 0 })).toThrow(
      /Plätze/,
    );
    expect(() => readUhsSectionInput({ name: "A", places: 1.5 })).toThrow(
      /Plätze/,
    );
    expect(() => readUhsSectionInput({ name: "A", color: "pink" })).toThrow(
      /Farbe/,
    );
  });
});

describe("UHS-Bereiche", () => {
  it("gives a new UHS the sections of the default template, other stations none", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    await createStation(db, {
      frameOperationId: op.id,
      name: "Stelle 2",
      author: "anna",
    });

    const sections = await listUhsSections(db, op.id);
    expect(sections.map((s) => [s.name, s.places, s.color])).toEqual([
      ["Sichtung", null, "gray"],
      ["Behandlung liegend", 4, "red"],
      ["Behandlung sitzend", 6, "yellow"],
      ["Beobachtung", null, "green"],
      ["Abtransport", null, "blue"],
    ]);
  });

  it("takes a changed template for UHS created afterwards", async () => {
    const db = await freshDb();
    await saveUhsSectionTemplates(db, {
      sections: [
        { name: "Liegend", places: 2, color: "red" },
        { name: "Sitzend" },
      ],
      actor: "admin",
    });
    expect((await listUhsSectionTemplates(db)).map((t) => t.name)).toEqual([
      "Liegend",
      "Sitzend",
    ]);
    const { op } = await setup(db);
    expect(await names(db, op.id)).toEqual(["Liegend", "Sitzend"]);
  });

  it("rejects a template with a duplicate name", async () => {
    const db = await freshDb();
    await expect(
      saveUhsSectionTemplates(db, {
        sections: [{ name: "A" }, { name: "a" }],
        actor: "admin",
      }),
    ).rejects.toThrow(/nur einmal/);
  });

  it("creates, changes, moves and retires sections and logs each change", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);

    const { id } = await createUhsSection(db, {
      stationId: uhs.id,
      section: { name: "Raucherecke", places: 2 },
      actor: "UHS 1 · UHS-Gerät 1 · Anna",
    });
    await updateUhsSection(db, {
      sectionId: id,
      section: { name: "Ruhe", places: 3, color: "violet" },
      actor: "chef",
    });
    await moveUhsSection(db, { sectionId: id, direction: "up" });
    expect((await names(db, op.id)).slice(-2)).toEqual(["Ruhe", "Abtransport"]);

    await retireUhsSection(db, {
      sectionId: id,
      actor: "chef",
      occupied: free,
    });
    expect(await names(db, op.id)).not.toContain("Ruhe");
    expect(
      (await listUhsSections(db, op.id, { includeRetired: true })).find(
        (s) => s.id === id,
      )?.retired,
    ).toBe(true);

    const log = (await listLogEntries(db, op.id)).map((e) => e.text);
    expect(log).toEqual(
      expect.arrayContaining([
        "UHS 1: Bereich „Raucherecke“ (2 Plätze) angelegt",
        "UHS 1: Bereich „Raucherecke“ (2 Plätze) geändert in „Ruhe“ (3 Plätze, Violett)",
        "UHS 1: Bereich „Ruhe“ stillgelegt",
      ]),
    );
  });

  it("rejects a name the UHS already has", async () => {
    const db = await freshDb();
    const { uhs } = await setup(db);
    await expect(
      createUhsSection(db, {
        stationId: uhs.id,
        section: { name: " sichtung " },
        actor: "chef",
      }),
    ).rejects.toThrow(/schon/);
  });

  it("refuses to retire an occupied section", async () => {
    const db = await freshDb();
    const { op } = await setup(db);
    const [first] = await listUhsSections(db, op.id);
    await expect(
      retireUhsSection(db, {
        sectionId: first.id,
        actor: "chef",
        occupied: async () => true,
      }),
    ).rejects.toThrow(/noch Patienten/);
  });

  it("lets a UHS device change only sections of its own UHS", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const other = await createStation(db, {
      frameOperationId: op.id,
      name: "UHS 2",
      kind: "uhs",
      author: "anna",
    });
    const sections = await listUhsSections(db, op.id);
    const foreign = sections.find((s) => s.stationId === other.id);
    await expect(
      updateUhsSection(db, {
        sectionId: foreign?.id ?? "",
        section: { name: "X" },
        actor: "Gerät",
        stationId: uhs.id,
      }),
    ).rejects.toThrow(/nicht gefunden/);
  });

  it("cannot be deleted, and changes nothing after the Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const { op, uhs } = await setup(db);
    const [first] = await listUhsSections(db, op.id);
    await expect(
      db.query("DELETE FROM uhs_sections WHERE id = $1", [first.id]),
    ).rejects.toThrow(/stilllegen/);
    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now() WHERE id = $1",
      [op.id],
    );
    await expect(
      createUhsSection(db, {
        stationId: uhs.id,
        section: { name: "Neu" },
        actor: "chef",
      }),
    ).rejects.toThrow(/abgeschlossen/);
  });
});
