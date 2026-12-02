import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { createIncident } from "@/server/incidents/incidents";
import { listEntries } from "@/server/journal/journal";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { createVehicle } from "@/server/masterdata/vehicles";
import { createStation } from "@/server/strength/stations";
import { ValidationError } from "@/server/validation";
import {
  assignVehicle,
  listFrameOperationVehicles,
  releaseVehicle,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import {
  type ArrivalInput,
  acceptVehicle,
  arrivalChoices,
  departVehicle,
  listStagingStays,
  stayView,
} from "./staging-stays";

async function setUp(db: Db) {
  const op = await insertFrameOperation(db, {
    name: "Lage",
    description: null,
  });
  const nord = await createStation(db, {
    frameOperationId: op.id,
    name: "BR Nord",
    kind: "bereitstellungsraum",
    author: "anna",
  });
  const sued = await createStation(db, {
    frameOperationId: op.id,
    name: "BR Süd",
    kind: "bereitstellungsraum",
    author: "anna",
  });
  const uhs = await createStation(db, {
    frameOperationId: op.id,
    name: "UHS 1",
    kind: "uhs",
    author: "anna",
  });
  return { op, nord, sued, uhs };
}

const FEUERWEHR: ArrivalInput = {
  callSign: "Florian Steinheim 1/44",
  vehicleType: "LF 20",
  organizationalUnitName: "FF Steinheim",
  crew: { leaders: 1, subLeaders: 1, crew: 7 },
  arrivedAt: null,
  contactName: "Gruppenführer Maier",
  contactPhone: "0170 1234567",
  note: null,
};

const accept = (
  db: Db,
  frameOperationId: string,
  stationId: string,
  arrival: Partial<ArrivalInput> = {},
) =>
  acceptVehicle(db, {
    frameOperationId,
    stationId,
    arrival: { ...FEUERWEHR, ...arrival },
    actor: "anna",
  });

const journalTexts = async (db: Db, frameOperationId: string) =>
  (await listEntries(db, frameOperationId)).map((e) => e.text);

describe("acceptVehicle", () => {
  it("deploys an unknown vehicle as a Fremdfahrzeug in the pool and records its arrival", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);

    const stay = await accept(db, op.id, nord.id);

    expect(stay).toMatchObject({
      stationId: nord.id,
      callSign: "Florian Steinheim 1/44",
      vehicleType: "LF 20",
      organizationalUnitName: "FF Steinheim",
      crew: { leaders: 1, subLeaders: 1, crew: 7 },
      foreign: true,
      contactName: "Gruppenführer Maier",
      contactPhone: "0170 1234567",
      departedAt: null,
    });
    expect(await listFrameOperationVehicles(db, op.id)).toMatchObject([
      {
        vehicleId: null,
        callSign: "Florian Steinheim 1/44",
        status: 2,
        incidentId: null,
      },
    ]);
    const texts = await journalTexts(db, op.id);
    expect(texts.at(-1)).toBe("Florian Steinheim 1/44 in BR Nord eingetroffen");
    // Ansprechpartner und Telefon stehen nicht im ETB.
    expect(texts.join("\n")).not.toMatch(/Maier|0170/);
    expect((await listLogEntries(db, op.id)).at(-1)).toMatchObject({
      kind: "fahrzeug-angenommen",
      text: "Florian Steinheim 1/44 in BR Nord eingetroffen: LF 20, FF Steinheim, Besatzung 1/1/7/9, Fremdfahrzeug",
    });
  });

  it("recognises a vehicle of the Stammdaten, ignoring case, and deploys it with the given crew", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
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

    const stay = await accept(db, op.id, nord.id, {
      callSign: "rk 83/1",
      crew: { leaders: 0, subLeaders: 1, crew: 1 },
    });

    expect(stay).toMatchObject({ callSign: "RK 83/1", foreign: false });
    expect(await listFrameOperationVehicles(db, op.id)).toMatchObject([
      { vehicleId: rtw.id, crew: { leaders: 0, subLeaders: 1, crew: 1 } },
    ]);
    // Eingesetzt wird es still; im ETB steht nur das Eintreffen.
    expect((await journalTexts(db, op.id)).at(-1)).toBe(
      "RK 83/1 in BR Nord eingetroffen",
    );
    expect(await journalTexts(db, op.id)).not.toContain("RK 83/1 eingesetzt");
  });

  it("takes an already deployed vehicle back from its Einsatz into the pool instead of deploying it twice", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
    const first = await accept(db, op.id, nord.id);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Brand",
      actor: "anna",
    });
    await assignVehicle(db, {
      id: first.vehicleId,
      incidentId: incident.id,
      actor: "anna",
    });

    const again = await accept(db, op.id, nord.id);

    expect(again.vehicleId).toBe(first.vehicleId);
    expect(await listFrameOperationVehicles(db, op.id)).toMatchObject([
      { id: first.vehicleId, incidentId: null },
    ]);
  });

  it("refuses a vehicle that is still in a room", async () => {
    const db = await freshDb();
    const { op, nord, sued } = await setUp(db);
    await accept(db, op.id, nord.id);

    await expect(accept(db, op.id, sued.id)).rejects.toThrow(
      new ValidationError("Florian Steinheim 1/44 ist schon in BR Nord."),
    );
  });

  it("names an arrival time other than now in the ETB", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);

    await accept(db, op.id, nord.id, {
      arrivedAt: "2026-12-02T13:05:00.000Z",
    });

    expect((await journalTexts(db, op.id)).at(-1)).toBe(
      "Florian Steinheim 1/44 in BR Nord um 14:05 eingetroffen",
    );
  });

  it.each([
    [{ callSign: " " }, "Der Funkrufname fehlt."],
    [{ vehicleType: "" }, "Die Fahrzeugart fehlt."],
    [{ arrivedAt: "gestern" }, "Ungültiger Zeitpunkt (Eintreffen)."],
    [
      { arrivedAt: "2099-01-01T00:00:00.000Z" },
      "Der Zeitpunkt (Eintreffen) liegt in der Zukunft.",
    ],
    [{ crew: { leaders: -1, subLeaders: 0, crew: 0 } }, /Besatzung/],
  ])("refuses %o and stores nothing", async (arrival, message) => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);

    await expect(accept(db, op.id, nord.id, arrival as never)).rejects.toThrow(
      message,
    );
    expect(await listStagingStays(db, op.id)).toEqual([]);
  });

  it("accepts only in a Bereitstellungsraum of this Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, uhs } = await setUp(db);
    const other = await insertFrameOperation(db, {
      name: "Andere",
      description: null,
    });

    await expect(accept(db, op.id, uhs.id)).rejects.toThrow(
      new ValidationError("Bereitstellungsraum nicht gefunden."),
    );
    await expect(
      accept(db, other.id, (await setUp(db)).nord.id),
    ).rejects.toThrow(
      new ValidationError("Bereitstellungsraum nicht gefunden."),
    );
  });

  it("accepts nothing while in Vorbereitung", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
    await setFrameOperationStatus(db, op.id, "planned");

    await expect(accept(db, op.id, nord.id)).rejects.toThrow(
      "Fahrzeuge lassen sich erst nach „Dienst eröffnen“ annehmen.",
    );
  });
});

describe("departVehicle", () => {
  async function inRoom(db: Db) {
    const fixture = await setUp(db);
    const stay = await accept(db, fixture.op.id, fixture.nord.id);
    return { ...fixture, stay };
  }

  const depart = (
    db: Db,
    stayId: string,
    departure: Parameters<typeof departVehicle>[1]["departure"],
    departedAt: string | null = null,
  ) => departVehicle(db, { stayId, departure, departedAt, actor: "ben" });

  it("assigns the vehicle to an Einsatz", async () => {
    const db = await freshDb();
    const { op, stay } = await inRoom(db);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Brand",
      actor: "anna",
    });

    expect(
      await depart(db, stay.id, { kind: "einsatz", incidentId: incident.id }),
    ).toBe(op.id);

    expect(await listFrameOperationVehicles(db, op.id)).toMatchObject([
      { incidentId: incident.id },
    ]);
    expect((await listStagingStays(db, op.id))[0]).toMatchObject({
      departure: "an Einsatz 1",
    });
    expect((await journalTexts(db, op.id)).at(-1)).toBe(
      "Florian Steinheim 1/44 hat BR Nord verlassen, an Einsatz 1",
    );
  });

  it("only notes a move to another room, which accepts it itself", async () => {
    const db = await freshDb();
    const { op, sued, stay } = await inRoom(db);

    await depart(db, stay.id, { kind: "raum", stationId: sued.id });

    const stays = await listStagingStays(db, op.id);
    expect(stays).toHaveLength(1);
    expect(stays[0]).toMatchObject({ departure: "in BR Süd" });
    expect((await journalTexts(db, op.id)).at(-1)).toBe(
      "Florian Steinheim 1/44 hat BR Nord verlassen, in BR Süd",
    );
    expect(await listFrameOperationVehicles(db, op.id)).toHaveLength(1);
  });

  it("releases the vehicle from the Rahmeneinsatz with one ETB entry", async () => {
    const db = await freshDb();
    const { op, stay } = await inRoom(db);
    const before = (await journalTexts(db, op.id)).length;

    await depart(db, stay.id, { kind: "entlassen" });

    expect(await listFrameOperationVehicles(db, op.id)).toEqual([]);
    const texts = await journalTexts(db, op.id);
    expect(texts.slice(before)).toEqual([
      "Florian Steinheim 1/44 hat BR Nord verlassen, entlassen",
    ]);
  });

  it("records a free target and an own time", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
    const stay = await accept(db, op.id, nord.id, {
      arrivedAt: new Date(Date.now() - 20 * 60_000).toISOString(),
    });
    const at = new Date(Date.now() - 10 * 60_000);

    await depart(
      db,
      stay.id,
      { kind: "sonstiges", note: "zur Wache" },
      at.toISOString(),
    );

    expect((await listStagingStays(db, op.id))[0]).toMatchObject({
      departure: "zur Wache",
      departedAt: at,
    });
    expect((await journalTexts(db, op.id)).at(-1)).toMatch(
      /^Florian Steinheim 1\/44 hat BR Nord um \d\d:\d\d verlassen: zur Wache$/,
    );
  });

  it("refuses a departure before the arrival", async () => {
    const db = await freshDb();
    const { stay } = await inRoom(db);

    await expect(
      depart(
        db,
        stay.id,
        { kind: "sonstiges", note: "weg" },
        new Date(Date.now() - 10 * 60_000).toISOString(),
      ),
    ).rejects.toThrow(
      new ValidationError("Der Abgang liegt vor dem Eintreffen."),
    );
  });

  it("refuses a second departure", async () => {
    const db = await freshDb();
    const { stay } = await inRoom(db);
    await depart(db, stay.id, { kind: "sonstiges", note: "weg" });

    await expect(
      depart(db, stay.id, { kind: "sonstiges", note: "weg" }),
    ).rejects.toThrow(
      new ValidationError(
        "Florian Steinheim 1/44 hat den Raum schon verlassen.",
      ),
    );
  });

  it.each([
    [{ kind: "flug" }, "Ungültiger Abgang."],
    [{ kind: "sonstiges", note: " " }, "Das Ziel fehlt."],
    [{ kind: "einsatz", incidentId: "x" }, /ID/],
  ])("refuses %o", async (departure, message) => {
    const db = await freshDb();
    const { stay } = await inRoom(db);

    await expect(depart(db, stay.id, departure as never)).rejects.toThrow(
      message,
    );
  });

  it("refuses the same room as target", async () => {
    const db = await freshDb();
    const { nord, stay } = await inRoom(db);

    await expect(
      depart(db, stay.id, { kind: "raum", stationId: nord.id }),
    ).rejects.toThrow(new ValidationError("Das ist derselbe Raum."));
  });
});

describe("dispatching from the room elsewhere", () => {
  it("counts assigning a vehicle in the room as its departure to that Einsatz", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
    const stay = await accept(db, op.id, nord.id);
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Brand",
      actor: "anna",
    });

    await assignVehicle(db, {
      id: stay.vehicleId,
      incidentId: incident.id,
      actor: "anna",
    });

    expect((await listStagingStays(db, op.id))[0]).toMatchObject({
      departure: "an Einsatz 1",
    });
  });

  it("counts releasing a vehicle in the room as its departure", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
    const stay = await accept(db, op.id, nord.id);

    await releaseVehicle(db, { id: stay.vehicleId, actor: "anna" });

    expect((await listStagingStays(db, op.id))[0]).toMatchObject({
      departure: "entlassen",
    });
  });
});

describe("arrivalChoices", () => {
  it("offers the active Fahrzeugarten, vehicles and Gliederungen of the Stammdaten", async () => {
    const db = await freshDb();
    const unit = await createOrganizationalUnit(
      db,
      { name: "OV Steinheim", kind: "ortsverein" },
      "chef",
    );
    await createVehicle(
      db,
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitId: unit.id,
        defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
        composition: null,
        traccarDevice: null,
      },
      "chef",
    );

    const choices = await arrivalChoices(db);

    expect(choices.vehicleTypes).toContain("RTW");
    expect(choices.knownVehicles).toEqual([
      {
        callSign: "RK 83/1",
        vehicleType: "RTW",
        organizationalUnitName: "OV Steinheim",
        crew: { leaders: 0, subLeaders: 1, crew: 2 },
      },
    ]);
    expect(choices.organizationalUnitNames).toEqual(["OV Steinheim"]);
  });
});

describe("stayView", () => {
  it("turns the times into ISO text", async () => {
    const db = await freshDb();
    const { op, nord } = await setUp(db);
    const stay = await accept(db, op.id, nord.id);

    expect(stayView(stay)).toMatchObject({
      stationId: nord.id,
      arrivedAt: stay.arrivedAt.toISOString(),
      departedAt: null,
    });
  });
});
