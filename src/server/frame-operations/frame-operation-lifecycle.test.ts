import { describe, expect, it } from "vitest";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { assign, assignmentBoard } from "@/server/helfer/assignments";
import { createHelfer } from "@/server/helfer/helfer";
import { createIncident, listIncidents } from "@/server/incidents/incidents";
import { appendEntry, listEntries } from "@/server/journal/journal";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createSection } from "@/server/sections/sections";
import { createStation } from "@/server/strength/stations";
import { ValidationError } from "@/server/validation";
import {
  assignVehicle,
  deployVehicle,
  listFrameOperationVehicles,
  releaseVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import {
  createViewLink,
  listViewLinks,
  onViewLinkEnded,
} from "@/server/viewlinks/view-links";
import { freshDb, raceBehindLock } from "@/test/db";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "./create-frame-operation";
import {
  closeFrameOperation,
  conflictState,
  listStartConflicts,
  markFrameOperationNotConducted,
  OPERATION_CLOSED_ENTRY_TEXT,
  openPreparedFrameOperation,
  SERVICE_OPENED_ENTRY_TEXT,
  START_CONFLICTS_CHANGED,
} from "./frame-operation-lifecycle";
import { FRAME_OPERATION_CLOSED, getFrameOperation } from "./frame-operations";

describe("closeFrameOperation", () => {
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

  it("records when and by whom it was closed", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const before = Date.now();

    await closeFrameOperation(db, op.id, "chef");

    const { rows } = await db.query<{ closed_at: Date; closed_by: string }>(
      "SELECT closed_at, closed_by FROM frame_operations WHERE id = $1",
      [op.id],
    );
    expect(rows[0].closed_by).toBe("chef");
    expect(rows[0].closed_at.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it("takes no ETB entry once closed: the ETB goes into the archive as it is", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    await closeFrameOperation(db, op.id);

    await expect(
      appendEntry(db, {
        frameOperationId: op.id,
        text: "nachträglich",
        type: "manuell",
        author: "anna",
        route: NO_ROUTE,
      }),
    ).rejects.toThrow(new ValidationError(FRAME_OPERATION_CLOSED));
    expect(await listEntries(db, op.id)).toHaveLength(2);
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
});

describe("closing a frame operation revokes its Ansichtslinks", () => {
  async function frameOperationWithLinks(db: Db) {
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    for (const label of ["Leitstelle", "Stab"]) {
      await createViewLink(db, { frameOperationId: op.id, label });
    }
    return op;
  }

  it("revokes every Ansichtslink of the closed frame operation in the name of who closed it", async () => {
    const db = await freshDb();
    const op = await frameOperationWithLinks(db);

    await closeFrameOperation(db, op.id, "anna");

    expect(
      (await listViewLinks(db, op.id)).map((l) => [l.label, l.revokedBy]),
    ).toEqual([
      ["Leitstelle", "anna"],
      ["Stab", "anna"],
    ]);
  });

  it("ends the open Live-Verbindungen of its Ansichtslinks at once, also when not conducted", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Hochwasser" });
    const link = await createViewLink(db, {
      frameOperationId: op.id,
      label: "",
    });
    const planned = await createFrameOperation(db, { name: "Vorbereitung" });
    await db.query(
      "UPDATE frame_operations SET status = 'planned' WHERE id = $1",
      [planned.id],
    );
    const ended: string[] = [];
    onViewLinkEnded(link.token, op.id, () => ended.push("aktiv"));
    onViewLinkEnded("anderes-token", planned.id, () => ended.push("geplant"));

    await closeFrameOperation(db, op.id, "anna");
    expect(ended).toEqual(["aktiv"]);

    await markFrameOperationNotConducted(db, planned.id, "anna");
    expect(ended).toEqual(["aktiv", "geplant"]);
  });

  it("changes nothing when the frame operation is already closed", async () => {
    const db = await freshDb();
    const op = await frameOperationWithLinks(db);
    await closeFrameOperation(db, op.id, "anna");
    const links = await listViewLinks(db, op.id);

    await closeFrameOperation(db, op.id, "bernd");

    expect(await listViewLinks(db, op.id)).toEqual(links);
  });

  it("rejects closing with an Rahmeneinsatz-ID that is not a UUID", async () => {
    const db = await freshDb();
    await expect(closeFrameOperation(db, "op-1")).rejects.toThrow(
      new ValidationError("Ungültige ID."),
    );
  });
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

describe("opening while vehicles and Helfer are in a running Rahmeneinsatz", () => {
  /**
   * „Stadtlauf“ läuft: RTW in Einsatz 1, Vico in der Führung. „Weinfest“ ist
   * vorbereitet, mit demselben RTW und Vico in der Führung.
   */
  async function inBoth(db: Db) {
    const running = await createFrameOperation(db, { name: "Stadtlauf" });
    const planned = await prepareFrameOperation(db, {
      name: "Weinfest",
      actor: "chef",
    });
    const vehicle = await createVehicle(
      db,
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );
    const old = await deployVehicle(db, {
      frameOperationId: running.id,
      vehicleId: vehicle.id,
      actor: "a",
    });
    const incident = await createIncident(db, {
      frameOperationId: running.id,
      title: "Verletzter Läufer",
      actor: "a",
    });
    await assignVehicle(db, {
      id: old.id,
      incidentId: incident.id,
      actor: "a",
    });
    const rtw = await deployVehicle(db, {
      frameOperationId: planned.id,
      vehicleId: vehicle.id,
      actor: "a",
    });
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
      "admin",
    );
    const vico = (
      await createHelfer(
        db,
        {
          firstName: "Vico",
          lastName: "Vogelgesang",
          organizationalUnitId: unit.id,
          email: null,
        },
        "admin",
      )
    ).id;
    for (const op of [running, planned]) {
      await assign(
        db,
        op.id,
        {
          userId: vico,
          target: { place: "fuehrung" },
          function: "fuehrungsassistenz",
        },
        "chef",
      );
    }
    return { running, planned, rtw, old, vico };
  }

  const callSigns = async (db: Db, id: string) =>
    (await listFrameOperationVehicles(db, id)).map((v) => v.callSign);
  const fuehrung = async (db: Db, id: string) =>
    (await assignmentBoard(db, id)).fuehrung.map((p) => p.displayName);

  it("lists what is still in a running Rahmeneinsatz, and where", async () => {
    const db = await freshDb();
    const { planned, rtw, vico } = await inBoth(db);

    expect(await listStartConflicts(db, planned.id)).toEqual([
      {
        id: rtw.id,
        kind: "fahrzeug",
        name: "RK 83/1",
        elsewhere: "Stadtlauf",
        detail: "Status 2, Einsatz 1",
        crew: [],
      },
      {
        id: vico,
        kind: "helfer",
        name: "Vico Vogelgesang (STM)",
        elsewhere: "Stadtlauf",
        detail: "Führung, Führungsassistenz",
      },
    ]);
  });

  it("does not open without a decision for each", async () => {
    const db = await freshDb();
    const { planned, rtw } = await inBoth(db);

    await expect(
      openPreparedFrameOperation(db, planned.id, "anna", {
        takeOver: [rtw.id],
        leave: [],
      }),
    ).rejects.toThrow(
      "Für „Vico Vogelgesang (STM)“ fehlt die Entscheidung, ob übernommen wird.",
    );
    expect((await getFrameOperation(db, planned.id))?.status).toBe("planned");
  });

  it("takes them over: out of the running Rahmeneinsatz, back from its Einsatz first", async () => {
    const db = await freshDb();
    const { running, planned, rtw, vico } = await inBoth(db);

    await openPreparedFrameOperation(db, planned.id, "anna", {
      takeOver: [rtw.id, vico],
      leave: [],
    });

    expect((await getFrameOperation(db, planned.id))?.status).toBe("active");
    expect(await callSigns(db, planned.id)).toEqual(["RK 83/1"]);
    expect(await callSigns(db, running.id)).toEqual([]);
    expect(await fuehrung(db, planned.id)).toEqual(["Vico Vogelgesang (STM)"]);
    expect(await fuehrung(db, running.id)).toEqual([]);
    expect((await listEntries(db, running.id)).map((e) => e.text)).toContain(
      "RK 83/1 an „Weinfest“ übergeben",
    );
    expect((await listLogEntries(db, running.id)).map((e) => e.text)).toContain(
      "RK 83/1 an „Weinfest“ übergeben",
    );
  });

  it("takes the Besatzung of a vehicle taken over along with it", async () => {
    const db = await freshDb();
    const { running, planned, rtw, old, vico } = await inBoth(db);
    const lea = (
      await createHelfer(
        db,
        {
          firstName: "Lea",
          lastName: "Lang",
          organizationalUnitId: (
            await createOrganizationalUnit(
              db,
              { name: "OV Murr", kind: "ortsverein", abbreviation: "MUR" },
              "admin",
            )
          ).id,
          email: null,
        },
        "admin",
      )
    ).id;
    await assign(
      db,
      running.id,
      {
        userId: lea,
        target: { place: "fahrzeug", vehicleId: old.id },
        function: "fahrzeugfuehrer",
      },
      "chef",
    );

    expect((await listStartConflicts(db, planned.id))[0].crew).toEqual([
      "Lea Lang (MUR)",
    ]);

    await openPreparedFrameOperation(db, planned.id, "anna", {
      takeOver: [rtw.id],
      leave: [vico],
    });

    const car = (await assignmentBoard(db, planned.id)).vehicles[0];
    expect(car.people).toMatchObject([
      { displayName: "Lea Lang (MUR)", function: "fahrzeugfuehrer" },
    ]);
    expect(car.crew).toEqual({ leaders: 0, subLeaders: 1, crew: 0 });
    expect((await assignmentBoard(db, running.id)).vehicles).toEqual([]);
  });

  it("names the running Rahmeneinsätze it took something from, so they hear of it", async () => {
    const db = await freshDb();
    const { running, planned, rtw, vico } = await inBoth(db);

    expect(
      await openPreparedFrameOperation(db, planned.id, "anna", {
        takeOver: [rtw.id, vico],
        leave: [],
      }),
    ).toEqual([running.id]);
  });

  it("names none when it took nothing", async () => {
    const db = await freshDb();
    const { planned, rtw, vico } = await inBoth(db);

    expect(
      await openPreparedFrameOperation(db, planned.id, "anna", {
        takeOver: [],
        leave: [rtw.id, vico],
      }),
    ).toEqual([]);
  });

  it("does not take over what changed since the dialog showed it", async () => {
    const db = await freshDb();
    const { running, planned, rtw, old, vico } = await inBoth(db);
    const seen = Object.fromEntries(
      (await listStartConflicts(db, planned.id)).map((c) => [
        c.id,
        conflictState(c),
      ]),
    );
    await db.query(
      "UPDATE frame_operation_vehicles SET status = 3 WHERE id = $1",
      [old.id],
    );

    await expect(
      openPreparedFrameOperation(db, planned.id, "anna", {
        takeOver: [rtw.id, vico],
        leave: [],
        seen,
      }),
    ).rejects.toThrow(START_CONFLICTS_CHANGED);
    expect((await getFrameOperation(db, planned.id))?.status).toBe("planned");
    expect(await callSigns(db, running.id)).toEqual(["RK 83/1"]);
  });

  it("does not take over a vehicle whose status changes while the opening waits for it", async () => {
    const db = await freshDb();
    const { running, planned, rtw, old, vico } = await inBoth(db);
    const seen = Object.fromEntries(
      (await listStartConflicts(db, planned.id)).map((c) => [
        c.id,
        conflictState(c),
      ]),
    );
    // Eine gleichzeitige Statusänderung im laufenden Rahmeneinsatz hält
    // seine Sperre, während „Dienst eröffnen“ beginnt.
    let release: () => void = () => {};
    let locked: () => void = () => {};
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const change = db.transaction(async (tx) => {
      await tx.query(
        "SELECT 1 FROM frame_operations WHERE id = $1 FOR UPDATE",
        [running.id],
      );
      locked();
      await new Promise<void>((resolve) => (release = resolve));
      await tx.query(
        "UPDATE frame_operation_vehicles SET status = 3 WHERE id = $1",
        [old.id],
      );
    });
    await isLocked;

    const opening = openPreparedFrameOperation(db, planned.id, "anna", {
      takeOver: [rtw.id, vico],
      leave: [],
      seen,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    release();
    await change;

    await expect(opening).rejects.toThrow(START_CONFLICTS_CHANGED);
    expect(await callSigns(db, running.id)).toEqual(["RK 83/1"]);
  });

  it("opens when what the dialog showed is still so", async () => {
    const db = await freshDb();
    const { planned, rtw, vico } = await inBoth(db);
    const seen = Object.fromEntries(
      (await listStartConflicts(db, planned.id)).map((c) => [
        c.id,
        conflictState(c),
      ]),
    );

    await openPreparedFrameOperation(db, planned.id, "anna", {
      takeOver: [rtw.id, vico],
      leave: [],
      seen,
    });

    expect((await getFrameOperation(db, planned.id))?.status).toBe("active");
  });

  it("leaves them where they are: out of the new Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { running, planned, rtw, vico } = await inBoth(db);

    await openPreparedFrameOperation(db, planned.id, "anna", {
      takeOver: [],
      leave: [rtw.id, vico],
    });

    expect(await callSigns(db, planned.id)).toEqual([]);
    expect(await callSigns(db, running.id)).toEqual(["RK 83/1"]);
    expect(await fuehrung(db, planned.id)).toEqual([]);
    expect(await fuehrung(db, running.id)).toEqual(["Vico Vogelgesang (STM)"]);
    expect((await listEntries(db, planned.id))[0].text).toBe(
      SERVICE_OPENED_ENTRY_TEXT,
    );
    expect((await listLogEntries(db, planned.id)).map((e) => e.text)).toContain(
      "RK 83/1 bleibt in „Stadtlauf“, nicht übernommen",
    );
  });

  it("is held by the database too: no start while something is in two running ones", async () => {
    const db = await freshDb();
    const { planned } = await inBoth(db);

    await expect(
      db.query("UPDATE frame_operations SET status = 'active' WHERE id = $1", [
        planned.id,
      ]),
    ).rejects.toThrow("bereits in „Stadtlauf“");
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
      "Dienst eröffnet\nAbschnitte: Nord, Süd\nStellen: UHSt 2, UHSt 1\n" +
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
      "Dienst eröffnet\nStellen: UHSt 2, UHSt 1\nFahrzeuge: RK 85/1 (0/0/2/2)",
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

  it("revokes its Ansichtslinks", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });
    await createViewLink(db, { frameOperationId: op.id, label: "Stab" });

    await markFrameOperationNotConducted(db, op.id, "anna");

    expect(await listViewLinks(db, op.id)).toEqual([
      expect.objectContaining({ label: "Stab", revokedBy: "anna" }),
    ]);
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

  it("is not what closing a Vorbereitung does: closing leaves it in Vorbereitung", async () => {
    const db = await freshDb();
    const op = await prepareFrameOperation(db, { name: "W", actor: "chef" });

    await closeFrameOperation(db, op.id, "anna");

    expect((await getFrameOperation(db, op.id))?.status).toBe("planned");
  });
});
