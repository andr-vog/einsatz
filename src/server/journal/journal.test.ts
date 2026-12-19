import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import {
  FRAME_OPERATION_CLOSED,
  FRAME_OPERATION_PLANNED,
  insertFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  appendEntry,
  lateEntryAllowed,
  listEntries,
  listIncidentEntries,
  listIncidentEntriesOf,
  requireEntryContent,
} from "./journal";

async function aFrameOperation(db: Awaited<ReturnType<typeof freshDb>>) {
  return insertFrameOperation(db, { name: "Hochwasser", description: null });
}

describe("journal", () => {
  it("rejects an empty or whitespace-only entry text in the domain", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const append = (text: string) =>
      appendEntry(db, {
        frameOperationId: op.id,
        text,
        type: "manuell",
        author: "a",
        route: NO_ROUTE,
      });

    await expect(append("")).rejects.toBeInstanceOf(ValidationError);
    await expect(append("   ")).rejects.toBeInstanceOf(ValidationError);
    expect(await listEntries(db, op.id)).toHaveLength(0);
  });

  it("refuses an entry for an Rahmeneinsatz that no longer exists", async () => {
    const db = await freshDb();

    await expect(
      appendEntry(db, {
        frameOperationId: randomUUID(),
        text: "Deich hält",
        type: "manuell",
        author: "anna",
        route: NO_ROUTE,
      }),
    ).rejects.toThrow(
      new ValidationError("Der Rahmeneinsatz existiert nicht mehr."),
    );
  });

  it("stores the trimmed entry text", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const entry = await appendEntry(db, {
      frameOperationId: op.id,
      text: "  Deich hält  ",
      type: "manuell",
      author: "a",
      route: NO_ROUTE,
    });
    expect(entry.text).toBe("Deich hält");
  });
  it("assigns gapless per-frame operation numbers starting at 1", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const first = await appendEntry(db, {
      frameOperationId: op.id,
      text: "A",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });
    const second = await appendEntry(db, {
      frameOperationId: op.id,
      text: "B",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    expect(first.number).toBe(1);
    expect(second.number).toBe(2);
  });

  it("serializes concurrent appends so numbers stay gapless and unique", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const entries = await Promise.all(
      ["A", "B", "C", "D", "E"].map((text) =>
        db.transaction((tx) =>
          appendEntry(tx, {
            frameOperationId: op.id,
            text,
            type: "manuell",
            author: "anna",
            route: NO_ROUTE,
          }),
        ),
      ),
    );

    expect(entries.map((e) => e.number).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("never gives a higher number an earlier time", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const append = (tx: Parameters<typeof appendEntry>[0], text: string) =>
      appendEntry(tx, {
        frameOperationId: op.id,
        text,
        type: "manuell",
        author: "anna",
        route: NO_ROUTE,
      });
    const begun = Promise.withResolvers<void>();
    const otherDone = Promise.withResolvers<void>();

    const late = db.transaction(async (tx) => {
      await tx.query("SELECT 1");
      begun.resolve();
      await otherDone.promise;
      return append(tx, "begun first, numbered second");
    });
    await begun.promise;
    const early = await db.transaction((tx) => append(tx, "numbered first"));
    otherDone.resolve();
    const second = await late;

    expect(second.number).toBe(early.number + 1);
    expect(second.createdAt.getTime()).toBeGreaterThanOrEqual(
      early.createdAt.getTime(),
    );
  });

  it("rejects a duplicate (frame_operation_id, number) via the UNIQUE constraint", async () => {
    // Backstop hinter der Lock-basierten Nummerierung: selbst wenn zwei parallele
    // Anhänge dieselbe Nummer berechnen würden, weist die DB den zweiten ab.
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const insertRaw = (number: number) =>
      db.query(
        `INSERT INTO journal_entries (id, frame_operation_id, number, text, type)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), op.id, number, "X", "manuell"],
      );

    await insertRaw(1);
    await expect(insertRaw(1)).rejects.toThrow();
  });

  it("numbers entries independently per frame operation", async () => {
    const db = await freshDb();
    const a = await aFrameOperation(db);
    const b = await aFrameOperation(db);

    const inA = await appendEntry(db, {
      frameOperationId: a.id,
      text: "A",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });
    const inB = await appendEntry(db, {
      frameOperationId: b.id,
      text: "B",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    expect(inA.number).toBe(1);
    expect(inB.number).toBe(1);
  });

  it("lists entries of a frame operation in order", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "first",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "second",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });

    const entries = await listEntries(db, op.id);
    expect(entries.map((e) => e.text)).toEqual(["first", "second"]);
  });

  it("stores Von, An and Weg trimmed and lists them with the entry", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const appended = await appendEntry(db, {
      frameOperationId: op.id,
      text: "Deich hält",
      type: "manuell",
      author: "anna",
      route: { sender: " UHSt 2 ", recipient: "EAL  ", channel: " Funk" },
    });

    const route = { sender: "UHSt 2", recipient: "EAL", channel: "Funk" };
    expect(appended).toMatchObject(route);
    expect(await listEntries(db, op.id)).toEqual([
      expect.objectContaining(route),
    ]);
  });

  it("stores blank Von, An and Weg as absent", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "Deich hält",
      type: "manuell",
      author: "anna",
      route: { sender: "  ", recipient: "", channel: " " },
    });

    expect(await listEntries(db, op.id)).toEqual([
      expect.objectContaining({ sender: null, recipient: null, channel: null }),
    ]);
  });

  it("lists an entry without a route with Von, An and Weg absent", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "Rahmeneinsatz eröffnet",
      type: "rahmeneinsatz-eröffnet",
      author: null,
      route: NO_ROUTE,
    });

    expect(await listEntries(db, op.id)).toEqual([
      expect.objectContaining({ sender: null, recipient: null, channel: null }),
    ]);
  });
});

/** Ein Einsatz unter dem Rahmeneinsatz, direkt in der Tabelle angelegt. */
async function anIncident(
  db: Awaited<ReturnType<typeof freshDb>>,
  frameOperationId: string,
  number: number,
): Promise<string> {
  const id = randomUUID();
  await db.query(
    `INSERT INTO incidents (id, frame_operation_id, number, title, reported_at)
     VALUES ($1, $2, $3, 'Verletzter Läufer', now())`,
    [id, frameOperationId, number],
  );
  return id;
}

describe("journal of an Einsatz", () => {
  const entry = (
    frameOperationId: string,
    incidentId: string | null,
    text: string,
  ) => ({
    frameOperationId,
    incidentId,
    text,
    type: "manuell" as const,
    author: "anna",
    route: NO_ROUTE,
  });

  it("numbers each ETB on its own: the Rahmeneinsatz and every Einsatz from 1", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const e1 = await anIncident(db, op.id, 1);
    const e2 = await anIncident(db, op.id, 2);

    const a = await appendEntry(db, entry(op.id, null, "Rahmen 1"));
    const b = await appendEntry(db, entry(op.id, e1, "Einsatz 1, Eintrag 1"));
    const c = await appendEntry(db, entry(op.id, e1, "Einsatz 1, Eintrag 2"));
    const d = await appendEntry(db, entry(op.id, e2, "Einsatz 2, Eintrag 1"));
    const e = await appendEntry(db, entry(op.id, null, "Rahmen 2"));

    expect([a, b, c, d, e].map((x) => [x.number, x.incidentId])).toEqual([
      [1, null],
      [1, e1],
      [2, e1],
      [1, e2],
      [2, null],
    ]);
  });

  it("keeps the ETB of the Rahmeneinsatz free of the entries of its Einsätze", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const e1 = await anIncident(db, op.id, 1);
    await appendEntry(db, entry(op.id, null, "Rahmen"));
    await appendEntry(db, entry(op.id, e1, "Im Einsatz"));

    expect((await listEntries(db, op.id)).map((x) => x.text)).toEqual([
      "Rahmen",
    ]);
    expect(
      (await listIncidentEntries(db, e1)).map((x) => [x.number, x.text]),
    ).toEqual([[1, "Im Einsatz"]]);
  });

  it("lists the entries of all Einsätze of a Rahmeneinsatz, by Einsatz and number", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const e1 = await anIncident(db, op.id, 1);
    const e2 = await anIncident(db, op.id, 2);
    const foreign = await anIncident(db, other.id, 1);
    await appendEntry(db, entry(op.id, e2, "Zwei"));
    await appendEntry(db, entry(op.id, e1, "Eins"));
    await appendEntry(db, entry(op.id, null, "Rahmen"));
    await appendEntry(db, entry(other.id, foreign, "Fremd"));

    expect(
      (await listIncidentEntriesOf(db, op.id)).map((x) => [
        x.incidentId,
        x.text,
      ]),
    ).toEqual(
      [
        [e1, "Eins"],
        [e2, "Zwei"],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
  });

  it("refuses an entry of an Einsatz under another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const other = await aFrameOperation(db);
    const foreign = await anIncident(db, other.id, 1);

    await expect(
      appendEntry(db, entry(op.id, foreign, "Falsch")),
    ).rejects.toThrow();
    expect(await listIncidentEntries(db, foreign)).toEqual([]);
  });
});

describe("requireEntryContent", () => {
  it("returns the content trimmed, a blank or missing Von, An and Weg as absent", () => {
    expect(
      requireEntryContent({ text: " Deich hält ", sender: " ", recipient: "" }),
    ).toEqual({
      text: "Deich hält",
      sender: null,
      recipient: null,
      channel: null,
    });
  });

  it("rejects a text that is blank once trimmed", () => {
    expect(() => requireEntryContent({ text: " \n", sender: null })).toThrow(
      new ValidationError("Der Text darf nicht leer sein."),
    );
  });

  it("rejects an array as content", () => {
    expect(() => requireEntryContent(["Deich hält"])).toThrow(
      new ValidationError("Ungültiger ETB-Eintrag."),
    );
  });

  it("counts the length of Von after trimming", () => {
    const value = "x".repeat(200);

    expect(
      requireEntryContent({ text: "Deich hält", sender: `  ${value}  ` }),
    ).toMatchObject({ sender: value });
  });
});

describe("the ETB of a Rahmeneinsatz in Vorbereitung", () => {
  it("takes no entry at all, whatever writes it", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Weihnachtsmarkt",
      description: null,
      status: "planned",
    });

    await expect(
      db.transaction((tx) =>
        appendEntry(tx, {
          frameOperationId: op.id,
          text: "Lage ruhig",
          type: "manuell",
          author: "anna",
          route: NO_ROUTE,
        }),
      ),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_PLANNED));
    expect(await listEntries(db, op.id)).toEqual([]);
  });
});

describe("an entry written on a device (offline mode)", () => {
  const HOUR = 60 * 60 * 1000;
  const appendFromDevice = (
    db: Awaited<ReturnType<typeof freshDb>>,
    frameOperationId: string,
    client: { id: string; recordedAt: Date | null },
    author = "anna",
  ) =>
    appendEntry(db, {
      frameOperationId,
      text: "Deich hält",
      type: "manuell",
      author,
      route: NO_ROUTE,
      client,
    });

  it("keeps the time it was recorded offline beside the time it arrived", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const recordedAt = new Date(Date.now() - HOUR);

    const entry = await appendFromDevice(db, op.id, {
      id: randomUUID(),
      recordedAt,
    });

    expect(entry.recordedAt).toEqual(recordedAt);
    expect(entry.createdAt.getTime()).toBeGreaterThan(recordedAt.getTime());
    expect((await listEntries(db, op.id))[0].recordedAt).toEqual(recordedAt);
  });

  it("has no offline time when written online", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const entry = await appendFromDevice(db, op.id, {
      id: randomUUID(),
      recordedAt: null,
    });

    expect(entry.recordedAt).toBeNull();
  });

  it("stands only once in the ETB when the device sends it twice", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const client = {
      id: randomUUID(),
      recordedAt: new Date(Date.now() - HOUR),
    };

    const first = await appendFromDevice(db, op.id, client);
    const again = await appendFromDevice(db, op.id, client);

    expect(again.id).toBe(first.id);
    expect(await listEntries(db, op.id)).toHaveLength(1);
  });

  it("refuses a device key that belongs to someone else's entry", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const client = { id: randomUUID(), recordedAt: null };
    await appendFromDevice(db, op.id, client, "anna");

    await expect(
      appendFromDevice(db, op.id, client, "bert"),
    ).rejects.toBeInstanceOf(ValidationError);
    const other = await aFrameOperation(db);
    await expect(
      appendFromDevice(db, other.id, client, "anna"),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("drops an implausible device time but keeps the entry", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);

    const future = await appendFromDevice(db, op.id, {
      id: randomUUID(),
      recordedAt: new Date(Date.now() + HOUR),
    });
    const ancient = await appendFromDevice(db, op.id, {
      id: randomUUID(),
      recordedAt: new Date(Date.now() - 4 * 24 * HOUR),
    });

    expect(future.recordedAt).toBeNull();
    expect(ancient.recordedAt).toBeNull();
    expect(await listEntries(db, op.id)).toHaveLength(2);
  });
});

describe("an offline entry that arrives after the Rahmeneinsatz was closed", () => {
  const HOUR = 60 * 60 * 1000;
  type TestDb = Awaited<ReturnType<typeof freshDb>>;

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Ein jetzt abgeschlossener Rahmeneinsatz; danach steht die Uhr der
   * Anwendung `hoursLater` Stunden später (die Datenbank setzt `closed_at`
   * selbst und lässt es nicht zurückdatieren).
   */
  async function closedFrameOperation(db: TestDb, hoursLater: number) {
    const op = await aFrameOperation(db);
    const {
      rows: [{ closed_at }],
    } = await db.query<{ closed_at: Date }>(
      `UPDATE frame_operations SET status = 'closed' WHERE id = $1
        RETURNING closed_at`,
      [op.id],
    );
    const closedAt = new Date(closed_at);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(closedAt.getTime() + hoursLater * HOUR);
    return { op, closedAt };
  }

  const appendFromDevice = (
    db: TestDb,
    frameOperationId: string,
    client: { id: string; recordedAt: Date | null },
  ) =>
    db.transaction((tx) =>
      appendEntry(tx, {
        frameOperationId,
        text: "Deich hält",
        type: "manuell",
        author: "anna",
        route: NO_ROUTE,
        client,
      }),
    );

  it("is taken up to 24 hours after the close if it was recorded before it", async () => {
    const db = await freshDb();
    const { op, closedAt } = await closedFrameOperation(db, 2);
    const recordedAt = new Date(closedAt.getTime() - HOUR);

    const entry = await appendFromDevice(db, op.id, {
      id: randomUUID(),
      recordedAt,
    });

    expect(entry.afterClose).toBe(true);
    expect(entry.recordedAt).toEqual(recordedAt);
    expect(await listEntries(db, op.id)).toEqual([
      expect.objectContaining({ id: entry.id, afterClose: true }),
    ]);
  });

  it("is refused once the 24 hours are over", async () => {
    const db = await freshDb();
    const { op, closedAt } = await closedFrameOperation(db, 25);

    await expect(
      appendFromDevice(db, op.id, {
        id: randomUUID(),
        recordedAt: new Date(closedAt.getTime() - HOUR),
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));
    expect(await listEntries(db, op.id)).toEqual([]);
  });

  it("is refused if it was recorded after the close, or without a device time", async () => {
    const db = await freshDb();
    const { op, closedAt } = await closedFrameOperation(db, 2);

    for (const recordedAt of [new Date(closedAt.getTime() + HOUR), null]) {
      await expect(
        appendFromDevice(db, op.id, { id: randomUUID(), recordedAt }),
      ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));
    }
    await expect(
      db.transaction((tx) =>
        appendEntry(tx, {
          frameOperationId: op.id,
          text: "online nachgeschoben",
          type: "manuell",
          author: "anna",
          route: NO_ROUTE,
        }),
      ),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));
    expect(await listEntries(db, op.id)).toEqual([]);
  });

  it("answers a repeated send with the entry saved before the close", async () => {
    const db = await freshDb();
    const op = await aFrameOperation(db);
    const client = { id: randomUUID(), recordedAt: null };
    const first = await appendFromDevice(db, op.id, client);
    await db.query(
      `UPDATE frame_operations SET status = 'closed', closed_at = clock_timestamp()
        WHERE id = $1`,
      [op.id],
    );

    const again = await appendFromDevice(db, op.id, client);

    expect(again.id).toBe(first.id);
    expect(again.afterClose).toBe(false);
  });
});

describe("lateEntryAllowed", () => {
  const closedAt = new Date("2026-12-19T12:00:00Z");
  const at = (iso: string) => new Date(iso);

  it("allows an entry recorded before the close, within 24 hours after it", () => {
    expect(
      lateEntryAllowed(
        at("2026-12-19T11:59:00Z"),
        closedAt,
        at("2026-12-20T11:59:00Z"),
      ),
    ).toBe(true);
  });

  it("refuses one recorded after the close, without a time or too late", () => {
    expect(
      lateEntryAllowed(
        at("2026-12-19T12:01:00Z"),
        closedAt,
        at("2026-12-19T13:00:00Z"),
      ),
    ).toBe(false);
    expect(lateEntryAllowed(null, closedAt, at("2026-12-19T13:00:00Z"))).toBe(
      false,
    );
    expect(
      lateEntryAllowed(
        at("2026-12-19T11:00:00Z"),
        closedAt,
        at("2026-12-20T12:01:00Z"),
      ),
    ).toBe(false);
    expect(
      lateEntryAllowed(
        at("2026-12-19T11:00:00Z"),
        null,
        at("2026-12-19T13:00:00Z"),
      ),
    ).toBe(false);
  });
});
