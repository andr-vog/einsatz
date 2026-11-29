import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import {
  insertFrameOperation,
  setFrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import {
  createMapSymbol,
  deleteMapSymbol,
  listMapSymbols,
} from "@/server/mapsymbols/map-symbols";
import { createOrganizationalUnit } from "@/server/masterdata/organizational-units";
import { createVehicle, setVehicleActive } from "@/server/masterdata/vehicles";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  acknowledgeSpeechRequest,
  createVehicleSymbol,
  deployVehicle,
  linkVehicleSymbol,
  listDeployableVehicles,
  listFrameOperationVehicles,
  listSymbolVehicles,
  releaseVehicle,
  requestSpeech,
  setVehicleCrew,
  setVehicleStatus,
  statusJournalTarget,
} from "./frame-operation-vehicles";

async function setUp(db: Db) {
  const op = await insertFrameOperation(db, {
    name: "Lage",
    description: null,
  });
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

const journalTexts = async (db: Db, frameOperationId: string) =>
  (await listEntries(db, frameOperationId)).map((e) => [
    e.type,
    e.text,
    e.author,
  ]);
const logOf = async (db: Db, frameOperationId: string) =>
  (await listLogEntries(db, frameOperationId)).map((e) => [
    e.kind,
    e.actor,
    e.text,
  ]);

describe("deployVehicle", () => {
  it("takes the vehicle over from the Stammdaten, with status 2, and records it in ETB and log", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);

    const deployed = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });

    expect(deployed).toMatchObject({
      frameOperationId: op.id,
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
    expect(await listFrameOperationVehicles(db, op.id)).toEqual([deployed]);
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
      frameOperationId: op.id,
      vehicleId: ktw.id,
      actor: "anna",
    });
    await setVehicleActive(db, ktw.id, false, "chef");
    expect((await listFrameOperationVehicles(db, op.id))[0]).toMatchObject({
      callSign: "RK 85/1",
    });
  });

  it("deploys a vehicle at most once per Rahmeneinsatz, but in several Rahmeneinsätze", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const other = await insertFrameOperation(db, {
      name: "B",
      description: null,
    });
    const deploy = (frameOperationId: string) =>
      deployVehicle(db, { frameOperationId, vehicleId: rtw.id, actor: "anna" });

    await deploy(op.id);
    await expect(deploy(op.id)).rejects.toThrow(
      "Das Fahrzeug „RK 83/1“ ist bereits eingesetzt.",
    );
    await expect(deploy(other.id)).resolves.toMatchObject({
      frameOperationId: other.id,
    });
  });

  it("deploys a vehicle once even when two try at the same time", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const results = await Promise.allSettled([
      deployVehicle(db, {
        frameOperationId: op.id,
        vehicleId: rtw.id,
        actor: "a",
      }),
      deployVehicle(db, {
        frameOperationId: op.id,
        vehicleId: rtw.id,
        actor: "b",
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await listFrameOperationVehicles(db, op.id)).toHaveLength(1);
  });

  it("refuses a deactivated or unknown vehicle and a closed or unknown Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    await setVehicleActive(db, ktw.id, false, "chef");
    const deploy = (frameOperationId: string, vehicleId: string) =>
      deployVehicle(db, { frameOperationId, vehicleId, actor: "anna" });

    await expect(deploy(op.id, ktw.id)).rejects.toThrow(
      "Fahrzeug nicht gefunden oder deaktiviert.",
    );
    await expect(
      deploy(op.id, "00000000-0000-0000-0000-000000000099"),
    ).rejects.toThrow("Fahrzeug nicht gefunden oder deaktiviert.");
    await expect(
      deploy("00000000-0000-0000-0000-000000000099", rtw.id),
    ).rejects.toThrow("Rahmeneinsatz nicht gefunden.");
    await setFrameOperationStatus(db, op.id, "closed");
    await expect(deploy(op.id, rtw.id)).rejects.toThrow(
      "Der Rahmeneinsatz ist abgeschlossen.",
    );
    expect(await listFrameOperationVehicles(db, op.id)).toEqual([]);
  });

  it("refuses a malformed ID", async () => {
    const db = await freshDb();
    const { op } = await setUp(db);
    await expect(
      deployVehicle(db, {
        frameOperationId: op.id,
        vehicleId: "x",
        actor: "a",
      }),
    ).rejects.toThrow("Ungültige ID.");
  });
});

describe("releaseVehicle", () => {
  it("releases the vehicle, records it and offers it again", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const deployed = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });

    expect(await releaseVehicle(db, { id: deployed.id, actor: "bert" })).toBe(
      op.id,
    );

    expect(await listFrameOperationVehicles(db, op.id)).toEqual([]);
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
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    const { rows } = await db.query("SELECT 1 FROM frame_operation_vehicles");
    expect(rows).toHaveLength(2);
  });

  it("refuses a vehicle released already, an unknown one and a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const a = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    const b = await deployVehicle(db, {
      frameOperationId: op.id,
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
    await setFrameOperationStatus(db, op.id, "closed");
    await expect(
      releaseVehicle(db, { id: b.id, actor: "anna" }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });

  it("releases a vehicle once even when two try at the same time", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const { id } = await deployVehicle(db, {
      frameOperationId: op.id,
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
  it("lists the active vehicles not deployed in this Rahmeneinsatz, by Funkrufname", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    expect(
      (await listDeployableVehicles(db, op.id)).map((v) => v.callSign),
    ).toEqual(["RK 83/1", "RK 85/1"]);
    await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "anna",
    });
    await setVehicleActive(db, ktw.id, false, "chef");
    expect(await listDeployableVehicles(db, op.id)).toEqual([]);
  });

  it("names the other open Rahmeneinsätze a vehicle is deployed in", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const other = await insertFrameOperation(db, {
      name: "Marathon",
      description: null,
    });
    const closed = await insertFrameOperation(db, {
      name: "Alt",
      description: null,
    });
    await deployVehicle(db, {
      frameOperationId: other.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await deployVehicle(db, {
      frameOperationId: closed.id,
      vehicleId: ktw.id,
      actor: "a",
    });
    await setFrameOperationStatus(db, closed.id, "closed");

    expect(
      (await listDeployableVehicles(db, op.id)).map((v) => [
        v.callSign,
        v.deployedIn,
      ]),
    ).toEqual([
      ["RK 83/1", ["Marathon"]],
      ["RK 85/1", []],
    ]);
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

describe("listFrameOperationVehicles", () => {
  it("lists only the deployed vehicles of the given Rahmeneinsatz, by Funkrufname", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const other = await insertFrameOperation(db, {
      name: "B",
      description: null,
    });
    await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: ktw.id,
      actor: "a",
    });
    await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await deployVehicle(db, {
      frameOperationId: other.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    expect(
      (await listFrameOperationVehicles(db, op.id)).map((v) => v.callSign),
    ).toEqual(["RK 83/1", "RK 85/1"]);
  });
});

async function deployedRtw(db: Db) {
  const { op, rtw } = await setUp(db);
  const vehicle = await deployVehicle(db, {
    frameOperationId: op.id,
    vehicleId: rtw.id,
    actor: "anna",
  });
  return { op, vehicle };
}

describe("setVehicleStatus", () => {
  it("changes the status and records it in ETB and log, with the one before", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);

    await setVehicleStatus(db, { id: vehicle.id, status: 3, actor: "carla" });

    const [changed] = await listFrameOperationVehicles(db, op.id);
    expect(changed.status).toBe(3);
    expect(changed.statusChangedAt.getTime()).toBeGreaterThan(
      vehicle.statusChangedAt.getTime(),
    );
    expect((await journalTexts(db, op.id)).at(-1)).toEqual([
      "fahrzeugstatus",
      "Status RK 83/1: 3 – Rahmeneinsatz übernommen (vorher 2)",
      "carla",
    ]);
    expect((await logOf(db, op.id)).at(-1)).toEqual([
      "fahrzeugstatus",
      "carla",
      "Fahrzeug „RK 83/1“: Status 2 → 3 (Rahmeneinsatz übernommen)",
    ]);
  });

  it("writes nothing when the status stays the same", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    const before = await journalTexts(db, op.id);
    await setVehicleStatus(db, { id: vehicle.id, status: 2, actor: "carla" });
    expect(await journalTexts(db, op.id)).toEqual(before);
  });

  it("refuses 5, 0 and any other value, a released vehicle and a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    for (const status of [5, 0, 9, "3", null]) {
      await expect(
        setVehicleStatus(db, {
          id: vehicle.id,
          status: status as number,
          actor: "carla",
        }),
      ).rejects.toThrow("Ungültiger Fahrzeugstatus.");
    }
    await setFrameOperationStatus(db, op.id, "closed");
    await expect(
      setVehicleStatus(db, { id: vehicle.id, status: 3, actor: "carla" }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
    await setFrameOperationStatus(db, op.id, "active");
    await releaseVehicle(db, { id: vehicle.id, actor: "anna" });
    await expect(
      setVehicleStatus(db, { id: vehicle.id, status: 3, actor: "carla" }),
    ).rejects.toThrow("Das Fahrzeug ist nicht eingesetzt.");
  });

  it("records every one of several status changes at the same time, each with the right one before", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    await Promise.all(
      [3, 4, 7, 8].map((status) =>
        setVehicleStatus(db, { id: vehicle.id, status, actor: "carla" }),
      ),
    );
    const texts = (await listLogEntries(db, op.id))
      .filter((e) => e.kind === "fahrzeugstatus")
      .map((e) => e.text.match(/Status (\d) → (\d)/)?.slice(1));
    expect(texts).toHaveLength(4);
    // Jeder Wechsel beginnt dort, wo der vorige endete.
    for (let i = 1; i < texts.length; i++) {
      expect(texts[i]?.[0]).toBe(texts[i - 1]?.[1]);
    }
    expect(texts[0]?.[0]).toBe("2");
  });
});

describe("statusJournalTarget", () => {
  it("is the ETB of the vehicle's Rahmeneinsatz until the Einsätze of Backlog 13", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    expect(statusJournalTarget(vehicle)).toBe(op.id);
  });
});

describe("a Sprechwunsch", () => {
  it("is noted beside the status, recorded, and ends when acknowledged", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);

    await requestSpeech(db, { id: vehicle.id, request: 5, actor: "carla" });
    const [asking] = await listFrameOperationVehicles(db, op.id);
    expect(asking).toMatchObject({ status: 2, speechRequest: 5 });
    expect(asking.speechRequestedAt).toBeInstanceOf(Date);

    await acknowledgeSpeechRequest(db, { id: vehicle.id, actor: "anna" });
    expect((await listFrameOperationVehicles(db, op.id))[0]).toMatchObject({
      status: 2,
      speechRequest: null,
      speechRequestedAt: null,
    });
    expect((await journalTexts(db, op.id)).slice(-2)).toEqual([
      ["sprechwunsch", "RK 83/1: Sprechwunsch (5)", "carla"],
      ["sprechwunsch-quittiert", "RK 83/1: Sprechwunsch quittiert", "anna"],
    ]);
    expect((await logOf(db, op.id)).slice(-2)).toEqual([
      ["sprechwunsch", "carla", "Fahrzeug „RK 83/1“: Sprechwunsch (5)"],
      [
        "sprechwunsch-quittiert",
        "anna",
        "Fahrzeug „RK 83/1“: Sprechwunsch (5) quittiert",
      ],
    ]);
  });

  it("becomes priorisiert with 0, but a plain one does not lower a priorisierter and says so", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    const ask = (request: number) =>
      requestSpeech(db, { id: vehicle.id, request, actor: "carla" });
    const current = async () =>
      (await listFrameOperationVehicles(db, op.id))[0].speechRequest;

    await ask(5);
    await ask(0);
    expect(await current()).toBe(0);
    const before = await journalTexts(db, op.id);
    await expect(ask(5)).rejects.toThrow(
      "Für „RK 83/1“ ist bereits ein priorisierter Sprechwunsch offen.",
    );
    await ask(0);
    expect(await current()).toBe(0);
    expect(await journalTexts(db, op.id)).toEqual(before);
    expect(before.at(-1)).toEqual([
      "sprechwunsch",
      "RK 83/1: Priorisierter Sprechwunsch (0)",
      "carla",
    ]);
  });

  it("refuses other values, and acknowledging without one", async () => {
    const db = await freshDb();
    const { vehicle } = await deployedRtw(db);
    for (const request of [1, 2, 9, "5", null]) {
      await expect(
        requestSpeech(db, {
          id: vehicle.id,
          request: request as number,
          actor: "carla",
        }),
      ).rejects.toThrow("Ungültiger Sprechwunsch.");
    }
    await expect(
      acknowledgeSpeechRequest(db, { id: vehicle.id, actor: "anna" }),
    ).rejects.toThrow("Es gibt keinen offenen Sprechwunsch.");
  });
});

describe("setVehicleCrew", () => {
  it("changes the Besatzung and records it in ETB and log, with the one before", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);

    await setVehicleCrew(db, {
      id: vehicle.id,
      crew: { leaders: 1, subLeaders: 1, crew: 2 },
      actor: "carla",
    });

    expect((await listFrameOperationVehicles(db, op.id))[0].crew).toEqual({
      leaders: 1,
      subLeaders: 1,
      crew: 2,
    });
    expect((await journalTexts(db, op.id)).at(-1)).toEqual([
      "besatzung-geändert",
      "Besatzung RK 83/1: 1/1/2/4 (vorher 0/1/2/3)",
      "carla",
    ]);
    expect((await logOf(db, op.id)).at(-1)).toEqual([
      "besatzung-geändert",
      "carla",
      "Fahrzeug „RK 83/1“: Besatzung 0/1/2/3 → 1/1/2/4",
    ]);
  });

  it("writes nothing when the Besatzung stays the same", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    const before = await journalTexts(db, op.id);
    await setVehicleCrew(db, {
      id: vehicle.id,
      crew: { leaders: 0, subLeaders: 1, crew: 2 },
      actor: "carla",
    });
    expect(await journalTexts(db, op.id)).toEqual(before);
  });

  it("refuses counts outside 0 to 99 and anything that is no Besatzung", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    for (const crew of [
      { leaders: -1, subLeaders: 0, crew: 0 },
      { leaders: 0, subLeaders: 100, crew: 0 },
      { leaders: 0, subLeaders: 0, crew: 1.5 },
      { leaders: "1", subLeaders: 0, crew: 0 },
      null,
      "1/1/2",
    ]) {
      await expect(
        setVehicleCrew(db, {
          id: vehicle.id,
          crew: crew as never,
          actor: "carla",
        }),
      ).rejects.toThrow(
        "Die Besatzung muss aus ganzen Zahlen von 0 bis 99 bestehen.",
      );
    }
    await setFrameOperationStatus(db, op.id, "closed");
    await expect(
      setVehicleCrew(db, {
        id: vehicle.id,
        crew: { leaders: 1, subLeaders: 1, crew: 2 },
        actor: "carla",
      }),
    ).rejects.toThrow("Der Rahmeneinsatz ist abgeschlossen.");
  });
});

describe("the Kartenzeichen of a vehicle", () => {
  const symbolIn = (db: Db, frameOperationId: string, text: string) =>
    createMapSymbol(db, {
      frameOperationId,
      composition: { grundzeichen: "kraftfahrzeug-landgebunden", text },
      lat: 50,
      lng: 8,
    });

  it("links an existing one and unlinks it again, both only in the log", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    const symbol = await symbolIn(db, op.id, "83-1");
    const journalBefore = await journalTexts(db, op.id);

    await linkVehicleSymbol(db, {
      id: vehicle.id,
      mapSymbolId: symbol.id,
      actor: "carla",
    });
    expect((await listFrameOperationVehicles(db, op.id))[0].mapSymbolId).toBe(
      symbol.id,
    );
    await linkVehicleSymbol(db, {
      id: vehicle.id,
      mapSymbolId: null,
      actor: "carla",
    });
    expect(
      (await listFrameOperationVehicles(db, op.id))[0].mapSymbolId,
    ).toBeNull();

    expect(await journalTexts(db, op.id)).toEqual(journalBefore);
    expect((await logOf(db, op.id)).slice(-2)).toEqual([
      [
        "fahrzeug-verknüpft",
        "carla",
        "Fahrzeug „RK 83/1“ mit Kartenzeichen „83-1“ verknüpft",
      ],
      [
        "fahrzeug-verknüpfung-gelöst",
        "carla",
        "Verknüpfung von Fahrzeug „RK 83/1“ mit Kartenzeichen „83-1“ gelöst",
      ],
    ]);
  });

  it("refuses a Kartenzeichen of another Rahmeneinsatz, one linked to another vehicle, and unlinking without a link", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const other = await insertFrameOperation(db, {
      name: "B",
      description: null,
    });
    const a = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    const b = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: ktw.id,
      actor: "a",
    });
    const foreign = await symbolIn(db, other.id, "fremd");
    const shared = await symbolIn(db, op.id, "geteilt");

    await expect(
      linkVehicleSymbol(db, { id: a.id, mapSymbolId: foreign.id, actor: "a" }),
    ).rejects.toThrow("Kartenzeichen nicht gefunden.");
    await linkVehicleSymbol(db, {
      id: a.id,
      mapSymbolId: shared.id,
      actor: "a",
    });
    await expect(
      linkVehicleSymbol(db, { id: b.id, mapSymbolId: shared.id, actor: "a" }),
    ).rejects.toThrow(
      "Dieses Kartenzeichen ist bereits mit „RK 83/1“ verknüpft.",
    );
    await expect(
      linkVehicleSymbol(db, { id: b.id, mapSymbolId: null, actor: "a" }),
    ).rejects.toThrow("Das Fahrzeug ist mit keinem Kartenzeichen verknüpft.");
    await expect(
      linkVehicleSymbol(db, { id: a.id, mapSymbolId: "x", actor: "a" }),
    ).rejects.toThrow("Ungültige ID.");
  });

  it("links a Kartenzeichen to only one of two vehicles linking it at the same time, and tells the other why", async () => {
    const db = await freshDb();
    const { op, rtw, ktw } = await setUp(db);
    const a = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    const b = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: ktw.id,
      actor: "a",
    });
    const shared = await symbolIn(db, op.id, "geteilt");

    const results = await Promise.allSettled(
      [a, b].map((v) =>
        linkVehicleSymbol(db, { id: v.id, mapSymbolId: shared.id, actor: "a" }),
      ),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [refused] = results.filter((r) => r.status === "rejected");
    expect((refused as PromiseRejectedResult).reason).toBeInstanceOf(
      ValidationError,
    );
    expect((refused as PromiseRejectedResult).reason.message).toMatch(
      /^Dieses Kartenzeichen ist bereits mit „RK 8[35]\/1“ verknüpft\.$/,
    );
  });

  it("creates a new one with the vehicle's sign and Funkrufname and links it", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);

    await createVehicleSymbol(db, {
      id: vehicle.id,
      lat: 53.5,
      lng: 10,
      actor: "carla",
    });

    const [symbol] = await listMapSymbols(db, op.id);
    expect(symbol).toMatchObject({
      composition: {
        grundzeichen: "kraftfahrzeug-landgebunden",
        text: "RK 83/1",
      },
      lat: 53.5,
      lng: 10,
      positionSource: "manual",
    });
    expect((await listFrameOperationVehicles(db, op.id))[0].mapSymbolId).toBe(
      symbol.id,
    );
    expect((await logOf(db, op.id)).at(-1)).toEqual([
      "fahrzeug-verknüpft",
      "carla",
      "Kartenzeichen „RK 83/1“ für Fahrzeug „RK 83/1“ angelegt und verknüpft",
    ]);
    await expect(
      createVehicleSymbol(db, { id: vehicle.id, lat: 99, lng: 10, actor: "c" }),
    ).rejects.toThrow();
  });

  it("only loses the link when the Kartenzeichen is deleted, and says so in the log", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    const symbol = await symbolIn(db, op.id, "83-1");
    await linkVehicleSymbol(db, {
      id: vehicle.id,
      mapSymbolId: symbol.id,
      actor: "a",
    });

    await deleteMapSymbol(db, op.id, symbol.id, "carla", false);

    expect((await listFrameOperationVehicles(db, op.id))[0]).toMatchObject({
      id: vehicle.id,
      mapSymbolId: null,
    });
    expect((await logOf(db, op.id)).at(-1)).toEqual([
      "fahrzeug-verknüpfung-gelöst",
      "carla",
      "Kartenzeichen „83-1“ gelöscht, Verknüpfung mit Fahrzeug „RK 83/1“ gelöst",
    ]);
  });
});

describe("listSymbolVehicles", () => {
  it("names status and Sprechwunsch of every linked deployed vehicle by its Kartenzeichen", async () => {
    const db = await freshDb();
    const { op, vehicle } = await deployedRtw(db);
    await createVehicleSymbol(db, {
      id: vehicle.id,
      lat: 50,
      lng: 8,
      actor: "a",
    });
    await setVehicleStatus(db, { id: vehicle.id, status: 4, actor: "a" });
    const [symbol] = await listMapSymbols(db, op.id);

    expect(await listSymbolVehicles(db, op.id)).toEqual(
      new Map([[symbol.id, { status: 4, speechRequest: null }]]),
    );
    await releaseVehicle(db, { id: vehicle.id, actor: "a" });
    expect(await listSymbolVehicles(db, op.id)).toEqual(new Map());
  });
});

describe("the database", () => {
  it("refuses to delete a deployed vehicle beside the application", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await expect(
      db.query("DELETE FROM frame_operation_vehicles"),
    ).rejects.toThrow("Eingesetzte Fahrzeuge lassen sich nicht löschen");
    await expect(db.query("TRUNCATE frame_operation_vehicles")).rejects.toThrow(
      "Eingesetzte Fahrzeuge lassen sich nicht löschen",
    );
  });

  it("keeps the vehicle deployed when its Kartenzeichen is deleted", async () => {
    const db = await freshDb();
    const { op, rtw } = await setUp(db);
    const symbol = await createMapSymbol(db, {
      frameOperationId: op.id,
      composition: {},
      lat: 50,
      lng: 8,
    });
    const { id } = await deployVehicle(db, {
      frameOperationId: op.id,
      vehicleId: rtw.id,
      actor: "a",
    });
    await db.query(
      "UPDATE frame_operation_vehicles SET map_symbol_id = $2 WHERE id = $1",
      [id, symbol.id],
    );
    await db.query("DELETE FROM map_symbols WHERE id = $1", [symbol.id]);
    expect((await listFrameOperationVehicles(db, op.id))[0]).toMatchObject({
      id,
      mapSymbolId: null,
    });
  });
});
