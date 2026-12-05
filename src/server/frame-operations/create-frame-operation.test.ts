import { describe, expect, it } from "vitest";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { listEntries } from "@/server/journal/journal";
import { setOrganizationDefaultView } from "@/server/settings/app-settings";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  changePlannedStart,
  createFrameOperation,
  OPERATION_OPENED_ENTRY_TEXT,
  prepareFrameOperation,
} from "./create-frame-operation";
import { openPreparedFrameOperation } from "./frame-operation-lifecycle";
import { getFrameOperation, listFrameOperations } from "./frame-operations";

describe("createFrameOperation", () => {
  it('creates an active frame operation with one automatic "Rahmeneinsatz eröffnet" journal entry', async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, {
      name: "Hochwasser",
      description: "Deich Nord",
    });

    expect(op).toMatchObject({
      name: "Hochwasser",
      description: "Deich Nord",
      status: "active",
    });

    const entries = await listEntries(db, op.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      number: 1,
      type: "rahmeneinsatz-eröffnet",
      text: OPERATION_OPENED_ENTRY_TEXT,
      state: "gueltig",
      author: null,
    });
  });

  it("takes the organisation's Standardausschnitt as its own", async () => {
    const db = await freshDb();
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    expect(op.defaultView).toEqual({ lat: 49, lng: 9.3, zoom: 13 });
  });

  it("has no Standardausschnitt while the organisation has none", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    expect(op.defaultView).toBeNull();
  });

  it("trims the Bezeichnung", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "  Hochwasser  " });
    expect(op.name).toBe("Hochwasser");
  });

  it("rejects an empty Bezeichnung and persists nothing", async () => {
    const db = await freshDb();
    await expect(
      createFrameOperation(db, { name: "   " }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await listFrameOperations(db)).toHaveLength(0);
  });

  it.each([
    [
      "a Bezeichnung of 201 characters",
      { name: "x".repeat(201) },
      "Die Bezeichnung darf höchstens 200 Zeichen lang sein.",
    ],
    [
      "a Beschreibung of 2,001 characters",
      { name: "Hochwasser", description: "x".repeat(2001) },
      "Die Beschreibung darf höchstens 2.000 Zeichen lang sein.",
    ],
  ])("rejects %s and persists nothing", async (_, input, message) => {
    const db = await freshDb();
    await expect(createFrameOperation(db, input)).rejects.toThrow(
      new ValidationError(message),
    );
    expect(await listFrameOperations(db)).toHaveLength(0);
  });

  it("counts the lengths after trimming", async () => {
    const db = await freshDb();
    const name = "x".repeat(200);
    const description = "x".repeat(2000);
    const op = await createFrameOperation(db, {
      name: ` ${name} `,
      description: ` ${description} `,
    });
    expect(op).toMatchObject({ name, description });
  });
});

describe("prepareFrameOperation", () => {
  it("creates a Rahmeneinsatz in Vorbereitung without any ETB entry", async () => {
    const db = await freshDb();
    const plannedStart = new Date("2026-12-05T07:00:00Z");
    const op = await prepareFrameOperation(db, {
      name: " Weihnachtsmarkt ",
      description: "Sanitätsdienst",
      plannedStart,
      actor: "chef",
    });

    expect(op).toMatchObject({
      name: "Weihnachtsmarkt",
      description: "Sanitätsdienst",
      status: "planned",
      plannedStart,
    });
    expect(await listEntries(db, op.id)).toEqual([]);
  });

  it("records the preparation in the technisches Einsatzprotokoll", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "Weihnachtsmarkt",
      actor: "chef",
    });

    expect(await listLogEntries(db, op.id)).toMatchObject([
      { kind: "dienst-vorbereitet", actor: "chef", text: "Dienst vorbereitet" },
    ]);
  });

  it("has no geplanter Beginn unless one is given", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "Weihnachtsmarkt",
      actor: "chef",
    });
    expect(op.plannedStart).toBeNull();
  });

  it("takes the organisation's Standardausschnitt like any new Rahmeneinsatz", async () => {
    const db = await freshDb();
    await setOrganizationDefaultView(
      db,
      { lat: 49, lng: 9.3, zoom: 13 },
      "chef",
    );
    const op = await prepareFrameOperation(db, {
      name: "Weihnachtsmarkt",
      actor: "chef",
    });
    expect(op.defaultView).toEqual({ lat: 49, lng: 9.3, zoom: 13 });
  });

  it.each([
    ["an empty Bezeichnung", { name: "  " }],
    ["a Bezeichnung of 201 characters", { name: "x".repeat(201) }],
    ["an invalid geplanter Beginn", { name: "W", plannedStart: new Date("x") }],
  ])("rejects %s and persists nothing", async (_, input) => {
    const db = await freshDb();
    await expect(
      prepareFrameOperation(db, { ...input, actor: "chef" }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await listFrameOperations(db)).toHaveLength(0);
  });
});

describe("the number of a Vorbereitung", () => {
  it("counts in the year of the geplanter Beginn", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "Silvesterlauf",
      plannedStart: new Date("2030-12-31T23:30:00Z"),
      actor: "chef",
    });
    // 00:30 deutscher Zeit: schon 2031.
    expect(op.number).toBe("2031-001");
  });

  it("gets a new number when the geplanter Beginn moves to another year, and keeps it on opening", async () => {
    const db = await freshDb();
    await prepareFrameOperation(db, {
      name: "Andere",
      plannedStart: new Date("2031-03-01T08:00:00Z"),
      actor: "chef",
    });
    const op = await prepareFrameOperation(db, {
      name: "Stadtlauf",
      plannedStart: new Date("2030-06-01T08:00:00Z"),
      actor: "chef",
    });
    expect(op.number).toBe("2030-001");

    await changePlannedStart(
      db,
      op.id,
      new Date("2031-06-01T08:00:00Z"),
      "anna",
    );
    expect((await getFrameOperation(db, op.id))?.number).toBe("2031-002");
    expect((await listLogEntries(db, op.id)).at(-1)?.text).toMatch(
      /; neue Nummer 2031-002$/,
    );

    await changePlannedStart(
      db,
      op.id,
      new Date("2031-07-01T08:00:00Z"),
      "anna",
    );
    expect((await getFrameOperation(db, op.id))?.number).toBe("2031-002");

    await openPreparedFrameOperation(db, op.id, "anna");
    expect((await getFrameOperation(db, op.id))?.number).toBe("2031-002");
  });
});

describe("changePlannedStart", () => {
  const NINE = new Date("2026-12-05T08:00:00Z");
  const EIGHT = new Date("2026-12-05T07:00:00Z");

  it("changes the geplanter Beginn of a Vorbereitung and records it in the technisches Protokoll", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "W",
      plannedStart: EIGHT,
      actor: "chef",
    });

    await changePlannedStart(db, op.id, NINE, "anna");

    expect((await getFrameOperation(db, op.id))?.plannedStart).toEqual(NINE);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "geplanter-beginn-geändert",
      actor: "anna",
      text: "Geplanter Beginn: Sa., 05.12.2026, 08:00 → Sa., 05.12.2026, 09:00",
    });
    expect(await listEntries(db, op.id)).toEqual([]);
  });

  it("clears and sets it again", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "W",
      plannedStart: EIGHT,
      actor: "chef",
    });

    await changePlannedStart(db, op.id, null, "anna");
    expect((await getFrameOperation(db, op.id))?.plannedStart).toBeNull();
    await changePlannedStart(db, op.id, NINE, "anna");

    expect(
      (await listLogEntries(db, op.id)).slice(-2).map((e) => e.text),
    ).toEqual([
      "Geplanter Beginn: Sa., 05.12.2026, 08:00 → ohne",
      "Geplanter Beginn: ohne → Sa., 05.12.2026, 09:00",
    ]);
  });

  it("records nothing when the geplanter Beginn stays the same", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "W",
      plannedStart: EIGHT,
      actor: "chef",
    });

    await changePlannedStart(db, op.id, new Date(EIGHT), "anna");

    expect(await listLogEntries(db, op.id)).toHaveLength(1);
  });

  it("refuses a change once the Dienst is open, changing nothing", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "W",
      plannedStart: EIGHT,
      actor: "chef",
    });
    await openPreparedFrameOperation(db, op.id, "anna");

    await expect(changePlannedStart(db, op.id, NINE, "anna")).rejects.toThrow(
      new ValidationError(
        "Der geplante Beginn lässt sich nur in der Vorbereitung ändern.",
      ),
    );
    expect((await getFrameOperation(db, op.id))?.plannedStart).toEqual(EIGHT);
  });

  it("refuses an invalid geplanter Beginn", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    await expect(
      changePlannedStart(db, op.id, new Date("x"), "anna"),
    ).rejects.toThrow(new ValidationError("Der geplante Beginn ist ungültig."));
  });
});
