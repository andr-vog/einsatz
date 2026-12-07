import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createSection } from "@/server/sections/sections";
import {
  assignVehicle,
  deployVehicle,
  setVehicleStatus,
} from "@/server/vehicles/frame-operation-vehicles";
import { backdateClosing } from "@/test/closing";
import { freshDb } from "@/test/db";
import { journalAndStrengthIn } from "@/test/frame-operation-fixture";
import { aLeadAccount } from "@/test/patient-device";
import { signIn } from "@/test/sign-in";
import {
  findMobileFrameOperation,
  frameOperationForMobileSession,
  listMobileFrameOperations,
  listMobileFrameOperationsOf,
  loadMobileSituation,
} from "./mobile-view";

const HOUR = 60 * 60 * 1000;

const anOperation = (
  db: Db,
  name: string,
  status: "planned" | "active" = "active",
) => insertFrameOperation(db, { name, description: null, status });

async function closedHoursAgo(db: Db, id: string, hours: number) {
  await closeFrameOperation(db, id, "anna");
  await backdateClosing(db, id, `${hours} hours`);
}

describe("listMobileFrameOperations", () => {
  it("lists the running Rahmeneinsätze with their open Einsätze counted, newest first", async () => {
    const db = await freshDb();
    const older = await anOperation(db, "Stadtlauf");
    const newer = await anOperation(db, "Hochwasser");
    await db.query(
      "UPDATE frame_operations SET started_at = now() - interval '2 hours' WHERE id = $1",
      [older.id],
    );
    await createIncident(db, {
      frameOperationId: older.id,
      title: "Läufer km 3",
      actor: "anna",
    });
    const closed = await createIncident(db, {
      frameOperationId: older.id,
      title: "Läufer km 5",
      actor: "anna",
    });
    await closeIncident(db, { id: closed.id, actor: "anna" });

    expect(await listMobileFrameOperations(db)).toMatchObject([
      { id: newer.id, name: "Hochwasser", closedAt: null, openIncidents: 0 },
      { id: older.id, name: "Stadtlauf", closedAt: null, openIncidents: 1 },
    ]);
  });

  it("leaves out Rahmeneinsätze in Vorbereitung", async () => {
    const db = await freshDb();
    await anOperation(db, "Sanitätsdienst Fest", "planned");
    expect(await listMobileFrameOperations(db)).toEqual([]);
  });

  it("keeps a closed Rahmeneinsatz for 24 hours after its close, then drops it", async () => {
    const db = await freshDb();
    const recent = await anOperation(db, "Gestern");
    const old = await anOperation(db, "Vorgestern");
    await closedHoursAgo(db, recent.id, 23);
    await closedHoursAgo(db, old.id, 25);

    const listed = await listMobileFrameOperations(db);
    expect(listed.map((o) => o.name)).toEqual(["Gestern"]);
    expect(listed[0].closedAt).toBeInstanceOf(Date);
  });
});

describe("findMobileFrameOperation", () => {
  it("finds a running Rahmeneinsatz and one closed less than 24 hours ago", async () => {
    const db = await freshDb();
    const running = await anOperation(db, "Läuft");
    const recent = await anOperation(db, "Gestern");
    await closedHoursAgo(db, recent.id, 23);

    expect(await findMobileFrameOperation(db, running.id)).toMatchObject({
      id: running.id,
      name: "Läuft",
    });
    expect(await findMobileFrameOperation(db, recent.id)).toMatchObject({
      id: recent.id,
    });
  });

  it("refuses one closed more than 24 hours ago, one in Vorbereitung and an unknown id", async () => {
    const db = await freshDb();
    const old = await anOperation(db, "Vorgestern");
    await closedHoursAgo(db, old.id, 25);
    const planned = await anOperation(db, "Fest", "planned");

    expect(await findMobileFrameOperation(db, old.id)).toBeNull();
    expect(await findMobileFrameOperation(db, planned.id)).toBeNull();
    expect(await findMobileFrameOperation(db, "kein-uuid")).toBeNull();
    expect(
      await findMobileFrameOperation(
        db,
        "00000000-0000-4000-8000-000000000000",
      ),
    ).toBeNull();
  });

  it("counts 24 hours from the given time", async () => {
    const db = await freshDb();
    const op = await anOperation(db, "Gestern");
    await closedHoursAgo(db, op.id, 1);
    const later = new Date(Date.now() + 24 * HOUR);
    expect(await findMobileFrameOperation(db, op.id, later)).toBeNull();
  });
});

describe("loadMobileSituation", () => {
  async function setUp(db: Db) {
    const op = await anOperation(db, "Stadtlauf");
    const rtw = await createVehicle(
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
    const ktw = await createVehicle(
      db,
      {
        callSign: "RK 85/1",
        vehicleType: "KTW",
        organizationalUnitId: null,
        defaultCrew: { leaders: 0, subLeaders: 0, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );
    return { op, rtw, ktw };
  }

  it("shows the open Einsätze without reporter, with Abschnitt and assigned call signs", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const section = await createSection(db, {
      frameOperationId: op.id,
      name: "Start/Ziel",
      actor: "anna",
    });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 3",
      keyword: "RD 1",
      address: "Marktplatz 1",
      reporter: "Erika Mustermann",
      sectionId: section.id,
      actor: "anna",
    });
    const closed = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 5",
      actor: "anna",
    });
    await closeIncident(db, { id: closed.id, actor: "anna" });
    const deployed = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    await assignVehicle(db, {
      id: deployed.id,
      incidentId: incident.id,
      actor: "anna",
    });

    const situation = await loadMobileSituation(db, op.id);

    expect(situation.incidents).toEqual([
      {
        number: incident.number,
        title: "Läufer km 3",
        keyword: "RD 1",
        address: "Marktplatz 1",
        sectionName: "Start/Ziel",
        callSigns: ["RK 83/1"],
        openedAt: incident.openedAt,
      },
    ]);
    expect(JSON.stringify(situation)).not.toContain("Erika");
  });

  it("sums the vehicles by status and the strength reports of the Stellen separately", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const a = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: ktw.id,
      actor: "anna",
    });
    await setVehicleStatus(db, { id: a.id, status: 3, actor: "anna" });
    await journalAndStrengthIn(db, op.id);

    const situation = await loadMobileSituation(db, op.id);

    expect(situation.vehicles).toEqual({
      byStatus: [
        { status: 2, vehicles: 1 },
        { status: 3, vehicles: 1 },
      ],
      total: { vehicles: 2, crew: { leaders: 0, subLeaders: 1, crew: 4 } },
    });
    expect(situation.strength).toMatchObject({
      leaders: 1,
      subLeaders: 2,
      crew: 6,
      additionalPersonnel: 0,
      stationCount: 1,
    });
  });

  it("is empty without vehicles and Stellen", async () => {
    const db = await freshDb();
    const { op } = await setUp(db);
    const situation = await loadMobileSituation(db, op.id);
    expect(situation.vehicles.total.vehicles).toBe(0);
    expect(situation.strength.stationCount).toBe(0);
  });
});

describe("frameOperationForMobileSession", () => {
  it("lets a session of Einsatzleiter mobil at a Rahmeneinsatz the mobile view shows", async () => {
    const db = await freshDb();
    const op = await anOperation(db, "Läuft");
    const token = await signIn(db, "einsatzleiter_mobil");
    expect(
      await frameOperationForMobileSession(db, token, op.id),
    ).toMatchObject({ id: op.id });
  });

  it("shows Admin and Führung every Rahmeneinsatz, the Führung from the Einteilung its own", async () => {
    const db = await freshDb();
    const op = await anOperation(db, "Läuft");
    const other = await anOperation(db, "Woanders");
    for (const role of ["admin", "fuehrung"] as const) {
      const token = await signIn(db, role);
      expect(
        await frameOperationForMobileSession(db, token, op.id),
      ).toMatchObject({ id: op.id });
    }
    const { token, userId } = await aLeadAccount(db, op.id);
    expect(
      await frameOperationForMobileSession(db, token, op.id),
    ).toMatchObject({ id: op.id });
    expect(
      await frameOperationForMobileSession(db, token, other.id),
    ).toBeNull();
    expect(
      (
        await listMobileFrameOperationsOf(db, { id: userId, role: "helfer" })
      ).map((o) => o.name),
    ).toEqual(["Läuft"]);
  });

  it("refuses Mitarbeit not assigned, no session and an unknown session", async () => {
    const db = await freshDb();
    const op = await anOperation(db, "Läuft");
    const token = await signIn(db, "mitarbeit");
    expect(await frameOperationForMobileSession(db, token, op.id)).toBeNull();
    expect(
      await frameOperationForMobileSession(db, undefined, op.id),
    ).toBeNull();
    expect(
      await frameOperationForMobileSession(db, "unbekannt", op.id),
    ).toBeNull();
  });

  it("refuses a Rahmeneinsatz closed more than 24 hours ago", async () => {
    const db = await freshDb();
    const op = await anOperation(db, "Vorgestern");
    await closedHoursAgo(db, op.id, 25);
    const token = await signIn(db, "einsatzleiter_mobil");
    expect(await frameOperationForMobileSession(db, token, op.id)).toBeNull();
  });
});
