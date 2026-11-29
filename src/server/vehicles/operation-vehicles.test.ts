import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listEntries } from "@/server/journal/journal";
import { createMapSymbol } from "@/server/mapsymbols/map-symbols";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { createVehicle, setVehicleActive } from "@/server/masterdata/vehicles";
import { listLogEntries } from "@/server/operationlog/operation-log";
import {
  insertOperation,
  setOperationStatus,
} from "@/server/operations/operations";
import { freshDb } from "@/test/db";
import {
  deployVehicle,
  listDeployableVehicles,
  listOperationVehicles,
  releaseVehicle,
} from "./operation-vehicles";

async function setUp(db: Db) {
  const op = await insertOperation(db, { name: "Lage", description: null });
  const unit = await createOrganizationalUnit(
    db,
    { name: "OV Musterstadt", kind: "ortsverein" },
    "chef",
  );
  const rtw = await createVehicle(
    db,
    {
      callSign: "RK 83/1",
      vehicleType: "RTW",
      organizationalUnitId: unit.id,
      defaultCrew: { leaders: 0, subLeaders: 1, crew: 2 },
      composition: { grundzeichen: "kraftfahrzeug-landgebunden", text: "RTW" },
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
  return { op, unit, rtw, ktw };
}

const journalTexts = async (db: Db, operationId: string) =>
  (await listEntries(db, operationId)).map((e) => [e.type, e.text, e.author]);
const logOf = async (db: Db, operationId: string) =>
  (await listLogEntries(db, operationId)).map((e) => [e.kind, e.actor, e.text]);

describe("deployVehicle", () => {
  it("takes the vehicle over from the Stammdaten, with status 2, and records it in ETB and log", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);

    const deployed = await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });

    expect(deployed).toMatchObject({
      operationId: op.id,
      vehicleId: rtw.id,
      callSign: "RK 83/1",
      vehicleType: "RTW",
      organizationalUnitName: "OV Musterstadt",
      composition: { grundzeichen: "kraftfahrzeug-landgebunden", text: "RTW" },
      crew: { leaders: 0, subLeaders: 1, crew: 2 },
      status: 2,
      speechRequest: null,
      mapSymbolId: null,
    });
    expect(await listOperationVehicles(db, op.id)).toEqual([deployed]);
    expect(await journalTexts(db, op.id)).toContainEqual([
      "fahrzeug-eingesetzt",
      "RK 83/1 eingesetzt",
      "anna",
    ]);
    expect(await logOf(db, op.id)).toEqual([
      [
        "fahrzeug-eingesetzt",
        "anna",
        "Fahrzeug „RK 83/1“ (RTW) eingesetzt, Besatzung 0/1/2/3, Status 2",
      ],
    ]);
  });

  it("keeps what it took over when the Stammdaten change later", async () => {
    const db = await freshDb();
    const { op, ktw } = await setUp(db);
    await deployVehicle(db, {
      operationId: op.id,
      vehicleId: ktw.id,
      actor: "anna",
    });
    await setVehicleActive(db, ktw.id, false, "chef");
    expect((await listOperationVehicles(db, op.id))[0]).toMatchObject({
      callSign: "RK 85/1",
    });
  });

  it("deploys a vehicle at most once per Einsatz, but in several Einsätze", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const other = await insertOperation(db, { name: "B", description: null });
    const deploy = (operationId: string) =>
      deployVehicle(db, { operationId, vehicleId: rtw.id, actor: "anna" });

    await deploy(op.id);
    await expect(deploy(op.id)).rejects.toThrow(
      "Das Fahrzeug „RK 83/1“ ist bereits eingesetzt.",
    );
    await expect(deploy(other.id)).resolves.toMatchObject({
      operationId: other.id,
    });
  });

  it("deploys a vehicle once even when two try at the same time", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const results = await Promise.allSettled([
      deployVehicle(db, { operationId: op.id, vehicleId: rtw.id, actor: "a" }),
      deployVehicle(db, { operationId: op.id, vehicleId: rtw.id, actor: "b" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await listOperationVehicles(db, op.id)).toHaveLength(1);
  });

  it("refuses a deactivated or unknown vehicle and a closed or unknown Einsatz", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    await setVehicleActive(db, ktw.id, false, "chef");
    const deploy = (operationId: string, vehicleId: string) =>
      deployVehicle(db, { operationId, vehicleId, actor: "anna" });

    await expect(deploy(op.id, ktw.id)).rejects.toThrow(
      "Fahrzeug nicht gefunden oder deaktiviert.",
    );
    await expect(
      deploy(op.id, "00000000-0000-0000-0000-000000000099"),
    ).rejects.toThrow("Fahrzeug nicht gefunden oder deaktiviert.");
    await expect(
      deploy("00000000-0000-0000-0000-000000000099", rtw.id),
    ).rejects.toThrow("Einsatz nicht gefunden.");
    await setOperationStatus(db, op.id, "closed");
    await expect(deploy(op.id, rtw.id)).rejects.toThrow(
      "Der Einsatz ist abgeschlossen.",
    );
    expect(await listOperationVehicles(db, op.id)).toEqual([]);
  });

  it("refuses a malformed ID", async () => {
    const db = await freshDb();
    const { op } = await setUp(db);
    await expect(
      deployVehicle(db, { operationId: op.id, vehicleId: "x", actor: "a" }),
    ).rejects.toThrow("Ungültige ID.");
  });
});

describe("releaseVehicle", () => {
  it("releases the vehicle, records it and offers it again", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const deployed = await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });

    expect(await releaseVehicle(db, { id: deployed.id, actor: "bert" })).toBe(
      op.id,
    );

    expect(await listOperationVehicles(db, op.id)).toEqual([]);
    expect(
      (await listDeployableVehicles(db, op.id)).map((v) => v.callSign),
    ).toContain("RK 83/1");
    expect(await journalTexts(db, op.id)).toContainEqual([
      "fahrzeug-herausgelöst",
      "RK 83/1 herausgelöst",
      "bert",
    ]);
    expect((await logOf(db, op.id)).at(-1)).toEqual([
      "fahrzeug-herausgelöst",
      "bert",
      "Fahrzeug „RK 83/1“ herausgelöst",
    ]);
    // Wieder einsetzbar; der frühere Eintrag bleibt in der Datenbank.
    await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    const { rows } = await db.query("SELECT 1 FROM operation_vehicles");
    expect(rows).toHaveLength(2);
  });

  it("refuses a vehicle released already, an unknown one and a closed Einsatz", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const a = await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    const b = await deployVehicle(db, {
      operationId: op.id,
      vehicleId: ktw.id,
      actor: "anna",
    });
    await releaseVehicle(db, { id: a.id, actor: "anna" });
    const notDeployed = "Das Fahrzeug ist nicht eingesetzt.";

    await expect(
      releaseVehicle(db, { id: a.id, actor: "anna" }),
    ).rejects.toThrow(notDeployed);
    await expect(
      releaseVehicle(db, {
        id: "00000000-0000-0000-0000-000000000099",
        actor: "anna",
      }),
    ).rejects.toThrow(notDeployed);
    await setOperationStatus(db, op.id, "closed");
    await expect(
      releaseVehicle(db, { id: b.id, actor: "anna" }),
    ).rejects.toThrow("Der Einsatz ist abgeschlossen.");
  });

  it("releases a vehicle once even when two try at the same time", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const { id } = await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    const results = await Promise.allSettled([
      releaseVehicle(db, { id, actor: "a" }),
      releaseVehicle(db, { id, actor: "b" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (await listLogEntries(db, op.id)).filter(
        (e) => e.kind === "fahrzeug-herausgelöst",
      ),
    ).toHaveLength(1);
  });
});

describe("listDeployableVehicles", () => {
  it("lists the active vehicles not deployed in this Einsatz, by Funkrufname", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    expect(
      (await listDeployableVehicles(db, op.id)).map((v) => v.callSign),
    ).toEqual(["RK 83/1", "RK 85/1"]);
    await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    await setVehicleActive(db, ktw.id, false, "chef");
    expect(await listDeployableVehicles(db, op.id)).toEqual([]);
  });

  it("names type and Gliederung", async () => {
    const db = await freshDb();
    const { op } = await setUp(db);
    expect((await listDeployableVehicles(db, op.id))[0]).toMatchObject({
      callSign: "RK 83/1",
      vehicleType: "RTW",
      organizationalUnitName: "OV Musterstadt",
    });
  });
});

describe("listOperationVehicles", () => {
  it("lists only the deployed vehicles of the given Einsatz, by Funkrufname", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const other = await insertOperation(db, { name: "B", description: null });
    await deployVehicle(db, {
      operationId: op.id,
      vehicleId: ktw.id,
      actor: "a",
    });
    await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await deployVehicle(db, {
      operationId: other.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    expect(
      (await listOperationVehicles(db, op.id)).map((v) => v.callSign),
    ).toEqual(["RK 83/1", "RK 85/1"]);
  });
});

describe("the database", () => {
  it("refuses to delete a deployed vehicle beside the application", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await expect(db.query("DELETE FROM operation_vehicles")).rejects.toThrow(
      "Eingesetzte Fahrzeuge lassen sich nicht löschen",
    );
    await expect(db.query("TRUNCATE operation_vehicles")).rejects.toThrow(
      "Eingesetzte Fahrzeuge lassen sich nicht löschen",
    );
  });

  it("keeps the vehicle deployed when its Kartenzeichen is deleted", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const symbol = await createMapSymbol(db, {
      operationId: op.id,
      composition: {},
      lat: 50,
      lng: 8,
    });
    const { id } = await deployVehicle(db, {
      operationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await db.query(
      "UPDATE operation_vehicles SET map_symbol_id = $2 WHERE id = $1",
      [id, symbol.id],
    );
    await db.query("DELETE FROM map_symbols WHERE id = $1", [symbol.id]);
    expect((await listOperationVehicles(db, op.id))[0]).toMatchObject({
      id,
      mapSymbolId: null,
    });
  });
});
