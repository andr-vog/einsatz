import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { createIncident, listIncidents } from "@/server/incidents/incidents";
import { appendEntry, listEntries } from "@/server/journal/journal";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createSection } from "@/server/sections/sections";
import { createStation } from "@/server/strength/stations";
import { ValidationError } from "@/server/validation";
import {
  deployVehicle,
  listFrameOperationVehicles,
  releaseVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import {
  createViewLink,
  listViewLinks,
  resolveViewAccess,
} from "@/server/viewlinks/view-links";
import { freshDb, raceBehindLock } from "@/test/db";
import {
  createFrameOperation,
  OPERATION_OPENED_ENTRY_TEXT,
  prepareFrameOperation,
} from "./create-frame-operation";
import {
  closeFrameOperation,
  markFrameOperationNotConducted,
  OPERATION_CLOSED_ENTRY_TEXT,
  openPreparedFrameOperation,
  reopenFrameOperation,
  SERVICE_OPENED_ENTRY_TEXT,
} from "./frame-operation-lifecycle";
import { getFrameOperation } from "./frame-operations";

describe("closeFrameOperation / reopenFrameOperation", () => {
  it('closes an active frame operation and appends an automatic "Rahmeneinsatz geschlossen" entry', async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await closeFrameOperation(db, op.id);

    expect((await getFrameOperation(db, op.id))?.status).toBe("closed");
    const entries = await listEntries(db, op.id);
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({
      number: 2,
      type: "rahmeneinsatz-geschlossen",
      text: OPERATION_CLOSED_ENTRY_TEXT,
      author: null,
    });
  });

  it('reopens a closed frame operation and appends an automatic "Rahmeneinsatz eröffnet" entry', async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await closeFrameOperation(db, op.id);
    await reopenFrameOperation(db, op.id);

    expect((await getFrameOperation(db, op.id))?.status).toBe("active");
    const entries = await listEntries(db, op.id);
    expect(entries.map((e) => e.type)).toEqual([
      "rahmeneinsatz-eröffnet",
      "rahmeneinsatz-geschlossen",
      "rahmeneinsatz-eröffnet",
    ]);
    expect(entries.map((e) => e.number)).toEqual([1, 2, 3]);
    expect(entries[2].text).toBe(OPERATION_OPENED_ENTRY_TEXT);
  });

  it("does nothing when closing an already-closed frame operation (no duplicate milestone)", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await closeFrameOperation(db, op.id);
    await closeFrameOperation(db, op.id);

    expect(
      (await listEntries(db, op.id)).filter(
        (e) => e.type === "rahmeneinsatz-geschlossen",
      ),
    ).toHaveLength(1);
  });

  it("writes one milestone when the frame operation is closed twice at once", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });

    await raceBehindLock(db, "SELECT id FROM frame_operations FOR UPDATE", [
      () => closeFrameOperation(db, op.id),
      () => closeFrameOperation(db, op.id),
    ]);

    expect(
      (await listEntries(db, op.id)).filter(
        (e) => e.type === "rahmeneinsatz-geschlossen",
      ),
    ).toHaveLength(1);
  });

  it("does nothing when reopening an already-active frame operation", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await reopenFrameOperation(db, op.id);
    expect(await listEntries(db, op.id)).toHaveLength(1); // only the initial opening entry
  });

  it("leaves a closed frame operation fully editable (no write-lock)", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await closeFrameOperation(db, op.id);
    await appendEntry(db, {
      frameOperationId: op.id,
      text: "nachträglich",
      type: "manuell",
      author: "anna",
      route: NO_ROUTE,
    });
    expect(
      (await listEntries(db, op.id)).some((e) => e.text === "nachträglich"),
    ).toBe(true);
  });
});

describe("closing a Rahmeneinsatz with open Einsätze", () => {
  it("closes them first, each with its entry in the Rahmen-ETB, then the Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Marathon" });
    await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });
    await createIncident(db, {
      frameOperationId: op.id,
      title: "Kreislauf km 30",
      actor: "anna",
    });

    await closeFrameOperation(db, op.id, "chef");

    expect(
      (await listIncidents(db, op.id)).map((i) => [
        i.number,
        i.status,
        i.closedBy,
      ]),
    ).toEqual([
      [1, "closed", "chef"],
      [2, "closed", "chef"],
    ]);
    expect((await listEntries(db, op.id)).slice(-3).map((e) => e.text)).toEqual(
      [
        "Einsatz 1 abgeschlossen: Läufer km 23",
        "Einsatz 2 abgeschlossen: Kreislauf km 30",
        OPERATION_CLOSED_ENTRY_TEXT,
      ],
    );
  });

  it("leaves the Einsätze closed when the Rahmeneinsatz is reopened", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Marathon" });
    await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer",
      actor: "anna",
    });
    await closeFrameOperation(db, op.id, "chef");

    await reopenFrameOperation(db, op.id);

    expect((await listIncidents(db, op.id))[0].status).toBe("closed");
  });
});

describe("closing a frame operation deletes its Ansichtslinks", () => {
  async function frameOperationWithLinks(db: Db) {
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    for (const label of ["Leitstelle", "Stab"]) {
      await createViewLink(db, { frameOperationId: op.id, label });
    }
    return op;
  }

  it("removes every Ansichtslink of the closed frame operation", async () => {
    const db = await freshDb();
    const op = await frameOperationWithLinks(db);

    await closeFrameOperation(db, op.id);

    expect(await listViewLinks(db, op.id)).toEqual([]);
  });

  it("changes nothing when the frame operation is already closed", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await closeFrameOperation(db, op.id);
    const link = await createViewLink(db, {
      frameOperationId: op.id,
      label: "Leitstelle",
    });

    await closeFrameOperation(db, op.id);

    expect(await listViewLinks(db, op.id)).toEqual([link]);
  });

  it("keeps old links dead after reopening, while new ones work", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const oldViewLink = await createViewLink(db, {
      frameOperationId: op.id,
      label: "Leitstelle",
    });

    await closeFrameOperation(db, op.id);
    await reopenFrameOperation(db, op.id);

    expect(await resolveViewAccess(db, oldViewLink.token)).toBeNull();
    const newViewLink = await createViewLink(db, {
      frameOperationId: op.id,
      label: "Leitstelle",
    });
    expect(await resolveViewAccess(db, newViewLink.token)).toEqual({
      frameOperationId: op.id,
    });
  });

  it.each([
    ["closing", closeFrameOperation],
    ["reopening", reopenFrameOperation],
  ])(
    "rejects %s with an Rahmeneinsatz-ID that is not a UUID",
    async (_, change) => {
      const db = await freshDb();
      await expect(change(db, "op-1")).rejects.toThrow(
        new ValidationError("Ungültige ID."),
      );
    },
  );
});

describe("openPreparedFrameOperation („Dienst eröffnen“)", () => {
  it("makes the Rahmeneinsatz active, starting now, with „Dienst eröffnet“ as first ETB entry", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, {
      name: "Weihnachtsmarkt",
      plannedStart: new Date("2026-12-05T07:00:00Z"),
      actor: "chef",
    });
    const before = new Date();

    await openPreparedFrameOperation(db, op.id, "anna");

    const opened = await getFrameOperation(db, op.id);
    expect(opened?.status).toBe("active");
    expect(opened?.startedAt.getTime()).toBeGreaterThanOrEqual(
      before.getTime() - 1000,
    );
    const entries = await listEntries(db, op.id);
    expect(entries).toMatchObject([
      {
        number: 1,
        type: "rahmeneinsatz-eröffnet",
        text: SERVICE_OPENED_ENTRY_TEXT,
        author: "anna",
      },
    ]);
    expect(entries[0].createdAt.getTime()).toBeGreaterThanOrEqual(
      opened?.startedAt.getTime() ?? 0,
    );
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "dienst-eröffnet",
      actor: "anna",
      text: "Dienst eröffnet",
    });
  });

  it("lets the ETB take entries after the opening", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    await openPreparedFrameOperation(db, op.id, "anna");

    await db.transaction((tx) =>
      appendEntry(tx, {
        frameOperationId: op.id,
        text: "Lage ruhig",
        type: "manuell",
        author: "anna",
        route: NO_ROUTE,
      }),
    );

    expect((await listEntries(db, op.id)).map((e) => e.number)).toEqual([1, 2]);
  });

  it("does nothing for an active or closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const active = await createFrameOperation(db, { name: "Läuft" });
    const closed = await createFrameOperation(db, { name: "Vorbei" });
    await closeFrameOperation(db, closed.id);

    await openPreparedFrameOperation(db, active.id, "anna");
    await openPreparedFrameOperation(db, closed.id, "anna");

    expect(await listEntries(db, active.id)).toHaveLength(1);
    expect((await getFrameOperation(db, closed.id))?.status).toBe("closed");
    expect(await listEntries(db, closed.id)).toHaveLength(2);
  });

  it("opens once when opened twice at once", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await raceBehindLock(db, "SELECT id FROM frame_operations FOR UPDATE", [
      () => openPreparedFrameOperation(db, op.id, "anna"),
      () => openPreparedFrameOperation(db, op.id, "berta"),
    ]);

    expect(await listEntries(db, op.id)).toHaveLength(1);
  });
});

describe("the ETB entry „Dienst eröffnet“", () => {
  async function prepared(db: Db, sections = ["Süd", "Nord"]) {
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    for (const name of sections) {
      await createSection(db, { frameOperationId: op.id, name, actor: "a" });
    }
    for (const name of ["UHSt 2", "UHSt 1"]) {
      await createStation(db, { frameOperationId: op.id, name, author: "a" });
    }
    for (const [callSign, crew] of [
      ["RK 85/1", { leaders: 0, subLeaders: 0, crew: 2 }],
      ["RK 83/1", { leaders: 0, subLeaders: 1, crew: 2 }],
    ] as const) {
      const vehicle = await createVehicle(
        db,
        {
          callSign,
          vehicleType: "RTW",
          organizationalUnitId: null,
          defaultCrew: crew,
          composition: null,
          traccarDevice: null,
        },
        "chef",
      );
      await deployVehicle(db, {
        frameOperationId: op.id,
        vehicleId: vehicle.id,
        actor: "a",
      });
    }
    return op;
  }

  it("records the prepared Abschnitte, Stellen and vehicles with their Besatzung", async () => {
    const db = await freshDb();
    const op = await prepared(db);

    await openPreparedFrameOperation(db, op.id, "anna");

    expect((await listEntries(db, op.id))[0].text).toBe(
      "Dienst eröffnet – Abschnitte: Nord, Süd · Stellen: UHSt 2, UHSt 1 · " +
        "Fahrzeuge: RK 83/1 (0/1/2/3), RK 85/1 (0/0/2/2), gesamt 0/1/4/5",
    );
  });

  it("names only what was prepared, and no total for a single vehicle", async () => {
    const db = await freshDb();
    const op = await prepared(db, []);
    const [first] = await listFrameOperationVehicles(db, op.id);
    await releaseVehicle(db, { id: first.id, actor: "a" });

    await openPreparedFrameOperation(db, op.id, "anna");

    expect((await listEntries(db, op.id))[0].text).toBe(
      "Dienst eröffnet – Stellen: UHSt 2, UHSt 1 · Fahrzeuge: RK 85/1 (0/0/2/2)",
    );
  });

  it("is just „Dienst eröffnet“ without anything prepared", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await openPreparedFrameOperation(db, op.id, "anna");

    expect((await listEntries(db, op.id))[0].text).toBe("Dienst eröffnet");
  });
});

describe("markFrameOperationNotConducted („Nicht durchgeführt“)", () => {
  it("closes a Vorbereitung as nicht durchgeführt, without any ETB entry", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await markFrameOperationNotConducted(db, op.id, "anna");

    expect(await getFrameOperation(db, op.id)).toMatchObject({
      status: "closed",
      notConducted: true,
    });
    expect(await listEntries(db, op.id)).toEqual([]);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "dienst-nicht-durchgeführt",
      actor: "anna",
      text: "Dienst nicht durchgeführt",
    });
  });

  it("deletes its Ansichtslinks", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    await createViewLink(db, { frameOperationId: op.id, label: "Stab" });

    await markFrameOperationNotConducted(db, op.id, "anna");

    expect(await listViewLinks(db, op.id)).toEqual([]);
  });

  it("does nothing for an active Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Läuft" });

    await markFrameOperationNotConducted(db, op.id, "anna");

    expect(await getFrameOperation(db, op.id)).toMatchObject({
      status: "active",
      notConducted: false,
    });
  });

  it("cannot be reopened", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    await markFrameOperationNotConducted(db, op.id, "anna");

    await reopenFrameOperation(db, op.id);

    expect((await getFrameOperation(db, op.id))?.status).toBe("closed");
    expect(await listEntries(db, op.id)).toEqual([]);
  });

  it("is not what closing a Vorbereitung does: closing leaves it in Vorbereitung", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await closeFrameOperation(db, op.id, "anna");

    expect((await getFrameOperation(db, op.id))?.status).toBe("planned");
  });
});
