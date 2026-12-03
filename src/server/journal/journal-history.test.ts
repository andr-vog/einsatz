import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  FRAME_OPERATION_CLOSED,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { ValidationError } from "@/server/validation";
import { freshDb, raceBehindLock } from "@/test/db";
import { appendEntry, listEntries, listIncidentEntries } from "./journal";
import { annulEntry, correctEntry } from "./journal-history";

async function manualEntry(db: Awaited<ReturnType<typeof freshDb>>) {
  const op = await insertFrameOperation(db, {
    name: "Hochwasser",
    description: null,
  });
  const entry = await appendEntry(db, {
    frameOperationId: op.id,
    text: "Deich hält",
    type: "manuell",
    author: "anna",
    route: NO_ROUTE,
  });
  return { op, entry };
}

describe("correctEntry", () => {
  it("keeps the prior fassung with its original author and makes the new one current", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);

    const corrected = await correctEntry(
      db,
      entry.id,
      { text: "Deich hält nicht", ...NO_ROUTE },
      "bernd",
    );
    expect(corrected.text).toBe("Deich hält nicht");
    expect(corrected.author).toBe("bernd");
    expect(corrected.editedAt).toBeInstanceOf(Date);
    expect(corrected.revisions).toHaveLength(1);
    expect(corrected.revisions[0]).toMatchObject({
      text: "Deich hält",
      author: "anna",
    });
    // The archived fassung keeps its own (original) timestamp, not the correction time.
    expect(corrected.revisions[0].createdAt.getTime()).toBe(
      entry.createdAt.getTime(),
    );
    expect(corrected.number).toBe(entry.number);
  });

  it("writes nothing when the correction changes nothing", async () => {
    const db = await freshDb();
    const { op, entry } = await manualEntry(db);

    await correctEntry(
      db,
      entry.id,
      { text: " Deich hält ", ...NO_ROUTE },
      "bernd",
    );

    const [reloaded] = await listEntries(db, op.id);
    expect(reloaded).toMatchObject({ author: "anna", editedAt: null });
    expect(reloaded.revisions).toEqual([]);
  });

  it("makes a new fassung when only the Weg changes, keeping the prior route in the prior fassung", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Deich",
      description: null,
    });
    const entry = await appendEntry(db, {
      frameOperationId: op.id,
      text: "Deich hält",
      type: "manuell",
      author: "anna",
      route: { sender: "UHSt 2", recipient: "EAL", channel: "Funk" },
    });

    await correctEntry(
      db,
      entry.id,
      {
        text: "Deich hält",
        sender: "UHSt 2",
        recipient: "EAL",
        channel: "Telefon",
      },
      "bernd",
    );

    const [reloaded] = await listEntries(db, op.id);
    expect(reloaded).toMatchObject({
      text: "Deich hält",
      sender: "UHSt 2",
      recipient: "EAL",
      channel: "Telefon",
      author: "bernd",
    });
    expect(reloaded.revisions).toEqual([
      expect.objectContaining({
        text: "Deich hält",
        author: "anna",
        sender: "UHSt 2",
        recipient: "EAL",
        channel: "Funk",
      }),
    ]);
  });

  it("stores the corrected route trimmed, with blank values as none", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);

    const corrected = await correctEntry(
      db,
      entry.id,
      { text: "Deich hält", sender: "  EAL ", recipient: "  ", channel: "" },
      "bernd",
    );

    expect(corrected).toMatchObject({
      sender: "EAL",
      recipient: null,
      channel: null,
    });
  });

  it("accumulates history over multiple corrections, oldest first", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);
    await correctEntry(db, entry.id, { text: "zweite", ...NO_ROUTE }, "bernd");
    await correctEntry(db, entry.id, { text: "dritte", ...NO_ROUTE }, "clara");

    const [reloaded] = await listEntries(db, entry.frameOperationId);
    expect(reloaded.text).toBe("dritte");
    expect(reloaded.revisions.map((r) => r.text)).toEqual([
      "Deich hält",
      "zweite",
    ]);
  });

  it("rejects correcting an automatic entry (unantastbar)", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Sturm" });
    const [auto] = await listEntries(db, op.id);
    expect(auto.type).toBe("rahmeneinsatz-eröffnet");
    await expect(
      correctEntry(db, auto.id, { text: "manipuliert", ...NO_ROUTE }, "anna"),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects correcting an unknown entry", async () => {
    const db = await freshDb();

    await expect(
      correctEntry(
        db,
        "00000000-0000-0000-0000-000000000000",
        { text: "Deich hält", ...NO_ROUTE },
        "bernd",
      ),
    ).rejects.toThrow(new ValidationError("Eintrag nicht gefunden."));
  });

  it("rejects an empty correction and changes nothing", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);
    await expect(
      correctEntry(db, entry.id, { text: "   ", ...NO_ROUTE }, "bernd"),
    ).rejects.toBeInstanceOf(ValidationError);
    const [reloaded] = await listEntries(db, entry.frameOperationId);
    expect(reloaded.text).toBe("Deich hält");
    expect(reloaded.revisions).toHaveLength(0);
  });
});

describe.each([
  "stelle-angelegt",
  "stelle-umbenannt",
  "stärkemeldung",
] as const)("a %s entry", (type) => {
  async function stationEntry(db: Awaited<ReturnType<typeof freshDb>>) {
    const op = await insertFrameOperation(db, {
      name: "Cyclassics",
      description: null,
    });
    return appendEntry(db, {
      frameOperationId: op.id,
      text: "Stelle angelegt: UHSt 3",
      type,
      author: "anna",
      route: NO_ROUTE,
    });
  }
  const onlyManual = new ValidationError(
    "Nur manuelle Einträge können geändert werden.",
  );

  it("cannot be corrected", async () => {
    const db = await freshDb();
    const entry = await stationEntry(db);
    await expect(
      correctEntry(db, entry.id, { text: "manipuliert", ...NO_ROUTE }, "bernd"),
    ).rejects.toThrow(onlyManual);
  });

  it("cannot be annulled", async () => {
    const db = await freshDb();
    const entry = await stationEntry(db);
    await expect(annulEntry(db, entry.id, "bernd")).rejects.toThrow(
      new ValidationError("Dieser Eintrag kann nicht annulliert werden."),
    );
  });
});

describe("a gesamtstärke-gemeldet entry", () => {
  async function totalStrengthEntry(db: Awaited<ReturnType<typeof freshDb>>) {
    const op = await insertFrameOperation(db, {
      name: "Cyclassics",
      description: null,
    });
    return appendEntry(db, {
      frameOperationId: op.id,
      text: "Gesamtstärke gemeldet: 0/0/0/0, +0 zusätzlich, 0 Personen (0 Stellen)",
      type: "gesamtstärke-gemeldet",
      author: "anna",
      route: NO_ROUTE,
    });
  }

  it("can be annulled", async () => {
    const db = await freshDb();
    const entry = await totalStrengthEntry(db);
    const annulled = await annulEntry(db, entry.id, "bernd");
    expect(annulled.state).toBe("annulliert");
    expect(annulled.text).toBe(entry.text);
  });

  it("cannot be annulled twice", async () => {
    const db = await freshDb();
    const entry = await totalStrengthEntry(db);
    await annulEntry(db, entry.id, "bernd");
    await expect(annulEntry(db, entry.id, "bernd")).rejects.toThrow(
      new ValidationError("Annullierte Einträge können nicht geändert werden."),
    );
  });

  it("cannot be corrected", async () => {
    const db = await freshDb();
    const entry = await totalStrengthEntry(db);
    await expect(
      correctEntry(db, entry.id, { text: "manipuliert", ...NO_ROUTE }, "bernd"),
    ).rejects.toThrow(
      new ValidationError("Nur manuelle Einträge können geändert werden."),
    );
  });
});

describe("annulEntry", () => {
  it("marks a manual entry annulliert while keeping its number and text", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);
    const annulled = await annulEntry(db, entry.id, "bernd");
    expect(annulled.state).toBe("annulliert");
    expect(annulled.number).toBe(entry.number);
    expect(annulled.text).toBe("Deich hält");
  });

  it("records who annulled the entry and when", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);
    expect(entry.annulledBy).toBeNull();
    expect(entry.annulledAt).toBeNull();

    const before = Date.now();
    const annulled = await annulEntry(db, entry.id, "bernd");

    expect(annulled.annulledBy).toBe("bernd");
    expect(annulled.annulledAt?.getTime()).toBeGreaterThanOrEqual(
      before - 1000,
    );
    expect(annulled.author).toBe(entry.author);
    expect((await listEntries(db, entry.frameOperationId)).at(-1)).toEqual(
      annulled,
    );
  });

  it("rejects annulling an unknown entry", async () => {
    const db = await freshDb();
    await expect(
      annulEntry(db, "00000000-0000-0000-0000-000000000000", "bernd"),
    ).rejects.toThrow(new ValidationError("Eintrag nicht gefunden."));
  });

  it("rejects annulling an automatic entry (unantastbar)", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Sturm" });
    const [auto] = await listEntries(db, op.id);
    await expect(annulEntry(db, auto.id, "bernd")).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("rejects correcting an already-annulled entry", async () => {
    const db = await freshDb();
    const { entry } = await manualEntry(db);
    await annulEntry(db, entry.id, "bernd");
    await expect(
      correctEntry(db, entry.id, { text: "neu", ...NO_ROUTE }, "bernd"),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("entries of a closed Einsatz", () => {
  it("can be neither corrected nor annulled; those of an open one can", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Marathon",
      description: null,
    });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      freeText: "Gestürzt",
      actor: "anna",
    });
    const [entry] = await listIncidentEntries(db, incident.id);
    const content = {
      text: "Gestürzt, ansprechbar",
      sender: null,
      recipient: null,
      channel: null,
    };

    await correctEntry(db, entry.id, content, "anna");
    await closeIncident(db, { id: incident.id, actor: "anna" });

    await expect(
      correctEntry(db, entry.id, { ...content, text: "Neu" }, "anna"),
    ).rejects.toThrow("Einsatz 1 ist abgeschlossen.");
    await expect(annulEntry(db, entry.id, "bernd")).rejects.toThrow(
      "Einsatz 1 ist abgeschlossen.",
    );
    expect((await listIncidentEntries(db, incident.id))[0]).toMatchObject({
      text: "Gestürzt, ansprechbar",
      state: "gueltig",
    });
  });
});

describe.each([
  {
    name: "correctEntry",
    change: (db: Db, entryId: string) =>
      correctEntry(db, entryId, { text: "Deich bricht", ...NO_ROUTE }, "bernd"),
  },
  {
    name: "annulEntry",
    change: (db: Db, entryId: string) => annulEntry(db, entryId, "bernd"),
  },
])("$name while the Rahmeneinsatz is being closed", ({ change }) => {
  it("waits for the closing and then refuses, leaving the entry as it was", async () => {
    const db = await freshDb();
    const { op, entry } = await manualEntry(db);

    const [result] = await raceBehindLock(
      db,
      `UPDATE frame_operations SET status = 'closed' WHERE id = '${op.id}'`,
      [() => change(db, entry.id)],
    );

    expect(result).toEqual({
      status: "rejected",
      reason: new ValidationError(FRAME_OPERATION_CLOSED),
    });
    expect(await listEntries(db, op.id)).toEqual([entry]);
  });
});
