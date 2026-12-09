import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  createFrameOperation,
  prepareFrameOperation,
} from "@/server/frame-operations/create-frame-operation";
import { closeFrameOperation } from "@/server/frame-operations/frame-operation-lifecycle";
import { listEntries } from "@/server/journal/journal";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createStation } from "@/server/strength/stations";
import {
  deployVehicle,
  releaseVehicle,
  setVehicleCrew,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { queuedPushes, subscribe } from "@/test/push";
import {
  addPresent,
  assign,
  assignableAbsent,
  assignmentBoard,
  assignmentHistory,
  crewFromAssignments,
  endAssignment,
  NOT_ASSIGNABLE,
} from "./assignments";
import { createHelfer, setHelferActive } from "./helfer";

async function setup(db: Db) {
  const unit = await createOrganizationalUnit(
    db,
    { name: "OV Steinheim", kind: "ortsverein", abbreviation: "STM" },
    "admin",
  );
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const helfer = async (firstName: string, lastName: string) =>
    (
      await createHelfer(
        db,
        { firstName, lastName, organizationalUnitId: unit.id, email: null },
        "admin",
      )
    ).id;
  const vico = await helfer("Vico", "Vogelgesang");
  const lea = await helfer("Lea", "Lang");
  const vehicle = async (callSign: string, vehicleType: string) => {
    const v = await createVehicle(
      db,
      {
        callSign,
        vehicleType,
        organizationalUnitId: unit.id,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "admin",
    );
    return deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: v.id,
      actor: "chef",
    });
  };
  const rtw = await vehicle("RK 83/1", "RTW");
  const trupp = await vehicle("RK 83/90", "Sanitätstrupp");
  const uhs = await createStation(db, {
    frameOperationId: op.id,
    name: "UHS Markt",
    kind: "uhs",
    author: "chef",
  });
  const stelle = await createStation(db, {
    frameOperationId: op.id,
    name: "Kasse",
    author: "chef",
  });
  return { unit, op, vico, lea, rtw, trupp, uhs, stelle };
}

const onVehicle = (vehicleId: string, fn = "helfer") => ({
  target: { place: "fahrzeug", vehicleId },
  function: fn,
});

const logOf = async (db: Db, id: string) =>
  (await listLogEntries(db, id)).map((e) => [e.kind, e.text]);

describe("assign", () => {
  it("puts a Helfer on a vehicle, whose Besatzung follows", async () => {
    const db = await freshDb();
    const { op, vico, lea, rtw } = await setup(db);

    await assign(
      db,
      op.id,
      { userId: vico, ...onVehicle(rtw.id, "fahrzeugfuehrer") },
      "chef",
    );
    await assign(db, op.id, { userId: lea, ...onVehicle(rtw.id) }, "chef");

    const board = await assignmentBoard(db, op.id);
    const car = board.vehicles.find((v) => v.id === rtw.id);
    expect(car?.people).toMatchObject([
      {
        displayName: "Vico Vogelgesang (STM)",
        function: "fahrzeugfuehrer",
        strength: "UF",
        hasAccess: false,
      },
      { displayName: "Lea Lang (STM)", function: "helfer", strength: "E" },
    ]);
    expect(car?.crew).toEqual({ leaders: 0, subLeaders: 1, crew: 1 });
    expect(board.present).toEqual([]);
    expect(await logOf(db, op.id)).toContainEqual([
      "helfer-eingeteilt",
      "Lea Lang (STM) eingeteilt: RK 83/1, Helfer (E)",
    ]);
  });

  it("tells the person with Benachrichtigungen, also when it ends", async () => {
    const db = await freshDb();
    const { op, vico, lea, rtw } = await setup(db);
    const endpoint = await subscribe(db, vico);

    await assign(
      db,
      op.id,
      { userId: vico, ...onVehicle(rtw.id, "fahrzeugfuehrer") },
      "chef",
    );
    await assign(db, op.id, { userId: lea, ...onVehicle(rtw.id) }, "chef");
    await endAssignment(db, op.id, vico, "chef");

    const tag = `einteilung-${op.id}`;
    expect(await queuedPushes(db)).toEqual([
      {
        endpoint,
        title: "Neue Einteilung",
        body: "RK 83/1, Fahrzeugführer (UF)",
        url: "/h",
        tag,
        urgent: false,
      },
      {
        endpoint,
        title: "Einteilung beendet",
        body: "RK 83/1, Fahrzeugführer (UF)",
        url: "/h",
        tag,
        urgent: false,
      },
    ]);
  });

  it("changes the Einteilung, ending the old one", async () => {
    const db = await freshDb();
    const { op, vico, rtw, uhs } = await setup(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");

    await assign(
      db,
      op.id,
      {
        userId: vico,
        target: { place: "stelle", stationId: uhs.id },
        function: "uhs-leitung",
        strength: "F",
      },
      "chef",
    );

    const board = await assignmentBoard(db, op.id);
    expect(board.vehicles.find((v) => v.id === rtw.id)?.people).toEqual([]);
    expect(board.stations).toMatchObject([
      { name: "UHS Markt", kind: "uhs", people: [{ strength: "F" }] },
    ]);
    expect(await logOf(db, op.id)).toContainEqual([
      "helfer-eingeteilt",
      "Vico Vogelgesang (STM) eingeteilt: UHS Markt, UHS-Leitung (F) (vorher RK 83/1, Helfer (E))",
    ]);
    const history = await assignmentHistory(db, op.id);
    expect(history).toMatchObject([
      { place: "RK 83/1", function: "Helfer", endedBy: "chef" },
      { place: "UHS Markt", function: "UHS-Leitung", endedAt: null },
    ]);
  });

  it("does nothing when the Einteilung stays the same", async () => {
    const db = await freshDb();
    const { op, vico } = await setup(db);
    const lead = {
      userId: vico,
      target: { place: "fuehrung" },
      function: "einsatzleitung",
    };
    await assign(db, op.id, lead, "chef");
    await assign(db, op.id, lead, "chef");
    expect(await assignmentHistory(db, op.id)).toHaveLength(1);
    expect((await assignmentBoard(db, op.id)).fuehrung).toMatchObject([
      { function: "einsatzleitung", strength: "F" },
    ]);
  });

  it("calls the Fahrzeugführer of a Trupp Truppführer", async () => {
    const db = await freshDb();
    const { op, vico, trupp } = await setup(db);
    await assign(
      db,
      op.id,
      { userId: vico, ...onVehicle(trupp.id, "fahrzeugfuehrer") },
      "chef",
    );
    expect(
      (await assignmentBoard(db, op.id)).vehicles.find(
        (v) => v.id === trupp.id,
      ),
    ).toMatchObject({ trupp: true });
    expect(await assignmentHistory(db, op.id)).toMatchObject([
      { function: "Truppführer" },
    ]);
  });

  it("refuses a Funktion that does not fit, a plain Stelle and a deactivated Helfer", async () => {
    const db = await freshDb();
    const { op, vico, rtw, stelle } = await setup(db);
    await expect(
      assign(
        db,
        op.id,
        { userId: vico, ...onVehicle(rtw.id, "uhs-leitung") },
        "chef",
      ),
    ).rejects.toThrow("passt nicht zu RK 83/1");
    await expect(
      assign(
        db,
        op.id,
        {
          userId: vico,
          target: { place: "stelle", stationId: stelle.id },
          function: "helfer",
        },
        "chef",
      ),
    ).rejects.toThrow("UHS oder einen Bereitstellungsraum");
    await setHelferActive(db, vico, false, "admin");
    await expect(
      assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef"),
    ).rejects.toThrow(NOT_ASSIGNABLE);
  });

  it("refuses a vehicle of another Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { vico, rtw } = await setup(db);
    const other = await createFrameOperation(db, { name: "Weinfest" });
    await expect(
      assign(db, other.id, { userId: vico, ...onVehicle(rtw.id) }, "chef"),
    ).rejects.toThrow("nicht eingesetzt");
  });
});

describe("assign in two Rahmeneinsätze", () => {
  async function twoOperations(db: Db) {
    const first = await setup(db);
    const other = await createFrameOperation(db, { name: "Weinfest" });
    const station = await createStation(db, {
      frameOperationId: other.id,
      name: "UHS Kelter",
      kind: "uhs",
      author: "chef",
    });
    const inOther = {
      target: { place: "stelle", stationId: station.id },
      function: "uhs-helfer",
    };
    return { ...first, other, inOther };
  }

  it("refuses a person assigned in another open Rahmeneinsatz, naming it", async () => {
    const db = await freshDb();
    const { op, vico, rtw, other, inOther } = await twoOperations(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");

    await expect(
      assign(db, other.id, { userId: vico, ...inOther }, "chef"),
    ).rejects.toThrow(
      "Vico Vogelgesang (STM) ist bereits in „Stadtlauf“ eingeteilt. Erst dort die Einteilung beenden.",
    );

    await endAssignment(db, op.id, vico, "chef");
    await assign(db, other.id, { userId: vico, ...inOther }, "chef");
    expect(
      (await assignmentBoard(db, other.id)).stations[0].people,
    ).toMatchObject([{ displayName: "Vico Vogelgesang (STM)" }]);
  });

  it("assigns a person in a Vorbereitung while assigned in a running Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, vico, rtw } = await twoOperations(db);
    const planned = await prepareFrameOperation(db, {
      name: "Herbstmarkt",
      actor: "chef",
    });
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");

    await assign(
      db,
      planned.id,
      {
        userId: vico,
        target: { place: "fuehrung" },
        function: "fuehrungsassistenz",
      },
      "chef",
    );
    expect((await assignmentBoard(db, planned.id)).fuehrung).toMatchObject([
      { displayName: "Vico Vogelgesang (STM)" },
    ]);
  });

  it("assigns the person again once the other Rahmeneinsatz is closed", async () => {
    const db = await freshDb();
    const { op, vico, rtw, other, inOther } = await twoOperations(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");
    await closeFrameOperation(db, op.id, "chef");

    await expect(
      assign(db, other.id, { userId: vico, ...inOther }, "chef"),
    ).resolves.toBeUndefined();
  });

  it("assigns in only one of two Rahmeneinsätze trying at the same time", async () => {
    const db = await freshDb();
    const { op, vico, rtw, other, inOther } = await twoOperations(db);
    const results = await Promise.allSettled([
      assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef"),
      assign(db, other.id, { userId: vico, ...inOther }, "chef"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("is held by the database too: one open Einteilung per person", async () => {
    const db = await freshDb();
    const { op, vico, rtw, other } = await twoOperations(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");
    await expect(
      db.query(
        `INSERT INTO assignments (id, frame_operation_id, user_id, place,
           function, strength, started_by)
         VALUES (gen_random_uuid(), $1, $2, 'fuehrung', 'fuehrungsassistenz',
                 'UF', 'chef')`,
        [other.id, vico],
      ),
    ).rejects.toThrow("bereits in „Stadtlauf“ eingeteilt");
  });
});

describe("Besatzung", () => {
  it("stays as set by hand until taken from the Einteilung again", async () => {
    const db = await freshDb();
    const { op, vico, lea, rtw } = await setup(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");
    await setVehicleCrew(db, {
      id: rtw.id,
      crew: { leaders: 0, subLeaders: 1, crew: 3 },
      actor: "chef",
    });
    await assign(db, op.id, { userId: lea, ...onVehicle(rtw.id) }, "chef");

    let car = (await assignmentBoard(db, op.id)).vehicles.find(
      (v) => v.id === rtw.id,
    );
    expect(car).toMatchObject({
      crewByHand: true,
      crew: { leaders: 0, subLeaders: 1, crew: 3 },
    });

    await crewFromAssignments(db, rtw.id, "chef");
    car = (await assignmentBoard(db, op.id)).vehicles.find(
      (v) => v.id === rtw.id,
    );
    expect(car).toMatchObject({
      crewByHand: false,
      crew: { leaders: 0, subLeaders: 0, crew: 2 },
    });
    expect((await listEntries(db, op.id)).map((e) => e.text).at(-1)).toMatch(
      /^Besatzung RK 83\/1: 0\/0\/2\/2/,
    );
  });

  it("is not by hand when nobody is assigned yet", async () => {
    const db = await freshDb();
    const { op, vico, rtw } = await setup(db);
    await setVehicleCrew(db, {
      id: rtw.id,
      crew: { leaders: 0, subLeaders: 1, crew: 3 },
      actor: "chef",
    });
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");
    expect(
      (await assignmentBoard(db, op.id)).vehicles.find((v) => v.id === rtw.id)
        ?.crew,
    ).toEqual({ leaders: 0, subLeaders: 0, crew: 1 });
  });
});

describe("endAssignment", () => {
  it("leaves the person present, or sends them home", async () => {
    const db = await freshDb();
    const { op, vico, rtw } = await setup(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");

    await endAssignment(db, op.id, vico, "chef");
    let board = await assignmentBoard(db, op.id);
    expect(board.present).toMatchObject([{ userId: vico }]);
    expect(board.vehicles.find((v) => v.id === rtw.id)?.crew).toEqual({
      leaders: 0,
      subLeaders: 0,
      crew: 0,
    });
    await expect(endAssignment(db, op.id, vico, "chef")).rejects.toThrow(
      "nicht eingeteilt",
    );

    await endAssignment(db, op.id, vico, "chef", { leave: true });
    board = await assignmentBoard(db, op.id);
    expect(board.present).toEqual([]);
    expect(
      (await logOf(db, op.id))
        .filter(([k]) => k !== "besatzung-geändert")
        .slice(-2),
    ).toEqual([
      [
        "einteilung-beendet",
        "Vico Vogelgesang (STM): Einteilung RK 83/1, Helfer (E) beendet",
      ],
      ["anwesenheit-beendet", "Vico Vogelgesang (STM) nicht mehr anwesend"],
    ]);
  });

  it("happens when the vehicle is released or the Rahmeneinsatz closed", async () => {
    const db = await freshDb();
    const { op, vico, lea, rtw } = await setup(db);
    await assign(db, op.id, { userId: vico, ...onVehicle(rtw.id) }, "chef");
    await assign(
      db,
      op.id,
      {
        userId: lea,
        target: { place: "fuehrung" },
        function: "einsatzleitung",
      },
      "chef",
    );

    await releaseVehicle(db, { id: rtw.id, actor: "chef" });
    let board = await assignmentBoard(db, op.id);
    expect(board.present).toMatchObject([{ userId: vico }]);

    await closeFrameOperation(db, op.id, "chef");
    expect(
      (await assignmentHistory(db, op.id)).every((a) => a.endedAt !== null),
    ).toBe(true);
    board = await assignmentBoard(db, op.id);
    expect(board.fuehrung).toEqual([]);
  });
});

describe("addPresent", () => {
  it("adds someone who came without the Registrierungs-QR", async () => {
    const db = await freshDb();
    const { op, vico, lea } = await setup(db);
    expect(
      (await assignableAbsent(db, op.id)).map((p) => p.displayName),
    ).toEqual(["Lea Lang (STM)", "Vico Vogelgesang (STM)"]);

    await addPresent(db, op.id, vico, "chef");
    await addPresent(db, op.id, vico, "chef");

    expect((await assignableAbsent(db, op.id)).map((p) => p.userId)).toEqual([
      lea,
    ]);
    expect(
      (await logOf(db, op.id)).filter(([k]) => k === "helfer-anwesend"),
    ).toEqual([
      ["helfer-anwesend", "Vico Vogelgesang (STM) ist anwesend (eingetragen)"],
    ]);
  });
});
