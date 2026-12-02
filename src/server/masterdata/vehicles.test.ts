import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Db } from "@/server/db/db";
import { listSystemLogEntries } from "@/server/systemlog/system-log";
import { ValidationError } from "@/server/validation";
import { freshDb } from "@/test/db";
import {
  createOrganizationalUnit,
  setOrganizationalUnitActive,
} from "./organizational-units";
import { createVehicleType, setVehicleTypeActive } from "./vehicle-types";
import {
  createVehicle,
  listVehicles,
  setVehicleActive,
  updateVehicle,
  type VehicleInput,
} from "./vehicles";

const RTW: VehicleInput = {
  callSign: "Rotkreuz Musterstadt 83/1",
  vehicleType: "RTW",
  organizationalUnitId: null,
  defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
  composition: null,
  traccarDevice: null,
};

const GPS_RTW = { id: 7, name: "GPS RTW" };

async function anOv(db: Db, name = "OV Musterstadt") {
  return createOrganizationalUnit(db, { name, kind: "ortsverein" }, "admin");
}

const lastLog = async (db: Db) => (await listSystemLogEntries(db))[0];

describe("createVehicle", () => {
  it("creates an active Fahrzeug and records it in the Systemprotokoll", async () => {
    const db = await freshDb();
    const ov = await anOv(db);

    const vehicle = await createVehicle(
      db,
      {
        ...RTW,
        callSign: " Rotkreuz Musterstadt 83/1 ",
        organizationalUnitId: ov.id,
        composition: { grundzeichen: "kraftfahrzeug-landgebunden" },
        traccarDevice: GPS_RTW,
      },
      "admin",
    );

    expect(vehicle).toMatchObject({
      callSign: "Rotkreuz Musterstadt 83/1",
      vehicleType: "RTW",
      organizationalUnitId: ov.id,
      defaultCrew: { leaders: 0, subLeaders: 1, crew: 1 },
      composition: { grundzeichen: "kraftfahrzeug-landgebunden" },
      traccarDeviceId: 7,
      traccarDeviceName: "GPS RTW",
      active: true,
    });
    expect(await listVehicles(db)).toEqual([vehicle]);
    expect(await lastLog(db)).toMatchObject({
      kind: "fahrzeug-angelegt",
      actor: "admin",
      text: "Fahrzeug „Rotkreuz Musterstadt 83/1“ (RTW) angelegt, Gliederung „OV Musterstadt“, Besatzung 0/1/1/2, Traccar-Gerät „GPS RTW“ (ID 7)",
    });
  });

  it("refuses a Funkrufname another Fahrzeug has, ignoring case, even an inactive one", async () => {
    const db = await freshDb();
    const first = await createVehicle(db, RTW, "admin");
    await setVehicleActive(db, first.id, false, "admin");
    await expect(
      createVehicle(
        db,
        { ...RTW, callSign: "rotkreuz musterstadt 83/1" },
        "admin",
      ),
    ).rejects.toThrow(
      new ValidationError(
        "Ein Fahrzeug mit dem Funkrufnamen „rotkreuz musterstadt 83/1“ gibt es schon.",
      ),
    );
  });

  it.each([
    [{ callSign: "  " }, "Der Funkrufname darf nicht leer sein."],
    [{ callSign: "x".repeat(201) }, /höchstens 200 Zeichen/],
    [{ vehicleType: "Panzer" }, "Ungültiger Fahrzeugtyp."],
    [
      { defaultCrew: { leaders: -1, subLeaders: 0, crew: 0 } },
      "Die Besatzung muss aus ganzen Zahlen von 0 bis 99 bestehen.",
    ],
    [
      { defaultCrew: { leaders: 0, subLeaders: 0, crew: 1.5 } },
      "Die Besatzung muss aus ganzen Zahlen von 0 bis 99 bestehen.",
    ],
    [{ composition: "RTW" }, "Ungültige Zeichen-Komposition."],
    [{ traccarDevice: { id: 0, name: "x" } }, "Ungültiges Traccar-Gerät."],
    [{ organizationalUnitId: "kaputt" }, "Ungültige ID."],
  ])("refuses %o", async (over, message) => {
    const db = await freshDb();
    await expect(
      createVehicle(db, { ...RTW, ...over } as never, "admin"),
    ).rejects.toThrow(message);
    expect(await listVehicles(db)).toEqual([]);
  });

  it("refuses an unknown or deactivated Gliederung", async () => {
    const db = await freshDb();
    const ov = await anOv(db);
    await setOrganizationalUnitActive(db, ov.id, false, "admin");
    for (const id of [randomUUID(), ov.id]) {
      await expect(
        createVehicle(db, { ...RTW, organizationalUnitId: id }, "admin"),
      ).rejects.toThrow(
        new ValidationError("Gliederung nicht gefunden oder deaktiviert."),
      );
    }
  });
});

describe("the Traccar-Gerät of a Fahrzeug", () => {
  it("belongs to one active Fahrzeug at a time", async () => {
    const db = await freshDb();
    await createVehicle(db, { ...RTW, traccarDevice: GPS_RTW }, "admin");
    await expect(
      createVehicle(
        db,
        {
          ...RTW,
          callSign: "Rotkreuz Musterstadt 83/2",
          traccarDevice: GPS_RTW,
        },
        "admin",
      ),
    ).rejects.toThrow(
      new ValidationError(
        "Das Traccar-Gerät ist schon mit dem Fahrzeug „Rotkreuz Musterstadt 83/1“ verknüpft.",
      ),
    );
  });

  it("is free again once its Fahrzeug is deactivated, which then cannot come back with it", async () => {
    const db = await freshDb();
    const old = await createVehicle(
      db,
      { ...RTW, traccarDevice: GPS_RTW },
      "admin",
    );
    await setVehicleActive(db, old.id, false, "admin");
    await createVehicle(
      db,
      { ...RTW, callSign: "Rotkreuz Musterstadt 83/2", traccarDevice: GPS_RTW },
      "admin",
    );

    await expect(setVehicleActive(db, old.id, true, "admin")).rejects.toThrow(
      new ValidationError(
        "Das Traccar-Gerät ist schon mit dem Fahrzeug „Rotkreuz Musterstadt 83/2“ verknüpft.",
      ),
    );
    expect((await listVehicles(db)).find((v) => v.id === old.id)?.active).toBe(
      false,
    );
  });
});

describe("updateVehicle", () => {
  it("changes the Fahrzeug and records what changed", async () => {
    const db = await freshDb();
    const ov = await anOv(db);
    const vehicle = await createVehicle(
      db,
      { ...RTW, traccarDevice: GPS_RTW },
      "admin",
    );

    await updateVehicle(
      db,
      vehicle.id,
      {
        ...RTW,
        callSign: "Rotkreuz Musterstadt 85/1",
        vehicleType: "KTW",
        organizationalUnitId: ov.id,
        defaultCrew: { leaders: 0, subLeaders: 0, crew: 2 },
        composition: { grundzeichen: "kraftfahrzeug-landgebunden" },
        traccarDevice: null,
      },
      "bert",
    );

    expect((await listVehicles(db))[0]).toMatchObject({
      callSign: "Rotkreuz Musterstadt 85/1",
      vehicleType: "KTW",
      organizationalUnitId: ov.id,
      traccarDeviceId: null,
      traccarDeviceName: null,
    });
    expect(await lastLog(db)).toMatchObject({
      kind: "fahrzeug-geändert",
      actor: "bert",
      text: "Fahrzeug „Rotkreuz Musterstadt 83/1“ geändert: Funkrufname „Rotkreuz Musterstadt 85/1“, Typ KTW, Gliederung „OV Musterstadt“, Besatzung 0/0/2/2, taktisches Zeichen, Traccar-Gerät keins",
    });
  });

  it("names only the new Traccar-Gerät when just that changed", async () => {
    const db = await freshDb();
    const vehicle = await createVehicle(db, RTW, "admin");
    await updateVehicle(
      db,
      vehicle.id,
      { ...RTW, traccarDevice: GPS_RTW },
      "admin",
    );
    expect((await lastLog(db)).text).toBe(
      "Fahrzeug „Rotkreuz Musterstadt 83/1“ geändert: Traccar-Gerät „GPS RTW“ (ID 7)",
    );
  });

  it("records nothing when nothing changed", async () => {
    const db = await freshDb();
    const vehicle = await createVehicle(db, RTW, "admin");
    await updateVehicle(db, vehicle.id, RTW, "admin");
    expect(await listSystemLogEntries(db)).toHaveLength(1);
  });

  it("keeps a Gliederung that was deactivated meanwhile", async () => {
    const db = await freshDb();
    const ov = await anOv(db);
    const vehicle = await createVehicle(
      db,
      { ...RTW, organizationalUnitId: ov.id },
      "admin",
    );
    await setOrganizationalUnitActive(db, ov.id, false, "admin");

    await updateVehicle(
      db,
      vehicle.id,
      { ...RTW, organizationalUnitId: ov.id, vehicleType: "KTW" },
      "admin",
    );
    expect((await listVehicles(db))[0]).toMatchObject({
      organizationalUnitId: ov.id,
      vehicleType: "KTW",
    });
  });

  it("refuses an unknown Fahrzeug", async () => {
    const db = await freshDb();
    await expect(updateVehicle(db, randomUUID(), RTW, "admin")).rejects.toThrow(
      new ValidationError("Fahrzeug nicht gefunden."),
    );
  });
});

describe("setVehicleActive", () => {
  it("deactivates and reactivates, recording each once", async () => {
    const db = await freshDb();
    const vehicle = await createVehicle(db, RTW, "admin");

    await setVehicleActive(db, vehicle.id, false, "admin");
    await setVehicleActive(db, vehicle.id, false, "admin");
    expect((await listVehicles(db))[0].active).toBe(false);
    await setVehicleActive(db, vehicle.id, true, "admin");

    expect(
      (await listSystemLogEntries(db)).slice(0, 2).map((e) => e.text),
    ).toEqual([
      "Fahrzeug „Rotkreuz Musterstadt 83/1“ reaktiviert",
      "Fahrzeug „Rotkreuz Musterstadt 83/1“ deaktiviert",
    ]);
    expect(await listSystemLogEntries(db)).toHaveLength(3);
  });
});

describe("listVehicles", () => {
  it("sorts by Funkrufname, ignoring case", async () => {
    const db = await freshDb();
    for (const callSign of ["Rotkreuz 83/2", "akkon 1", "Rotkreuz 83/1"]) {
      await createVehicle(db, { ...RTW, callSign }, "admin");
    }
    expect((await listVehicles(db)).map((v) => v.callSign)).toEqual([
      "akkon 1",
      "Rotkreuz 83/1",
      "Rotkreuz 83/2",
    ]);
  });
});

describe("a Fahrzeug in the database", () => {
  it("cannot be deleted or emptied", async () => {
    const db = await freshDb();
    await createVehicle(db, RTW, "admin");
    for (const sql of ["DELETE FROM vehicles", "TRUNCATE vehicles CASCADE"]) {
      await expect(db.query(sql)).rejects.toThrow(/nicht löschen/);
    }
    expect(await listVehicles(db)).toHaveLength(1);
  });
});

describe("Fahrzeugart aus den Stammdaten", () => {
  it("takes a Fahrzeugart created in the Stammdaten", async () => {
    const db = await freshDb();
    await createVehicleType(db, { name: "RTW-I" }, "admin");

    const vehicle = await createVehicle(
      db,
      { ...RTW, vehicleType: "RTW-I" },
      "admin",
    );

    expect(vehicle.vehicleType).toBe("RTW-I");
  });

  it("refuses a deactivated Fahrzeugart for a new vehicle, but lets a vehicle keep it", async () => {
    const db = await freshDb();
    const type = await createVehicleType(db, { name: "RTW-I" }, "admin");
    const vehicle = await createVehicle(
      db,
      { ...RTW, vehicleType: "RTW-I" },
      "admin",
    );
    await setVehicleTypeActive(db, type.id, false, "admin");

    await expect(
      createVehicle(
        db,
        { ...RTW, callSign: "Rotkreuz 83/2", vehicleType: "RTW-I" },
        "admin",
      ),
    ).rejects.toThrow(new ValidationError("Ungültiger Fahrzeugtyp."));
    await updateVehicle(
      db,
      vehicle.id,
      { ...RTW, vehicleType: "RTW-I", callSign: "Rotkreuz 83/9" },
      "admin",
    );
    expect((await listVehicles(db))[0].callSign).toBe("Rotkreuz 83/9");
  });
});
