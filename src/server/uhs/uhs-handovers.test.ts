import { describe, expect, it } from "vitest";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  closeIncident,
  createIncident,
  getIncident,
  reopenIncident,
} from "@/server/incidents/incidents";
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { createStation } from "@/server/strength/stations";
import {
  assignVehicle,
  deployForeignVehicleDirect,
} from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { aUhs, signInUhsDevice } from "@/test/patient-device";
import {
  finishHandedIncident,
  HANDOVER_NOT_FOUND,
  listHandedIncidents,
} from "./uhs-handovers";

async function setup() {
  const db = await freshDb();
  const op = await createFrameOperation(db, { name: "Stadtlauf" });
  const uhs1 = await aUhs(db, op.id);
  const uhs2 = await aUhs(db, op.id, "UHS 2");
  const incident = await createIncident(db, {
    frameOperationId: op.id,
    title: "Läufer km 23",
    actor: "anna",
  });
  return { db, op, uhs1, uhs2, incident };
}

describe("listHandedIncidents", () => {
  it("lists an Einsatz closed with „an UHS übergeben“ at that UHS with its vehicles", async () => {
    const { db, op, uhs1, uhs2, incident } = await setup();
    const rtw = await deployForeignVehicleDirect(db, {
      frameOperationId: op.id,
      vehicle: {
        callSign: "RTW 1/83-1",
        vehicleType: "RTW",
        crew: { leaders: 0, subLeaders: 1, crew: 1 },
      },
      actor: "anna",
    });
    await assignVehicle(db, {
      id: rtw.id,
      incidentId: incident.id,
      actor: "anna",
    });

    await closeIncident(db, {
      id: incident.id,
      actor: "chef",
      handOverTo: uhs1,
    });

    expect(await listHandedIncidents(db, op.id, uhs1)).toMatchObject([
      {
        id: incident.id,
        label: "E 1",
        title: "Läufer km 23",
        stationId: uhs1,
        vehicles: "RTW 1/83-1",
      },
    ]);
    expect(await listHandedIncidents(db, op.id, uhs2)).toEqual([]);
  });

  it("lists neither a plain close nor a reopened Einsatz", async () => {
    const { db, op, uhs1, incident } = await setup();
    await closeIncident(db, { id: incident.id, actor: "chef" });
    expect(await listHandedIncidents(db, op.id)).toEqual([]);

    await reopenIncident(db, { id: incident.id, actor: "chef" });
    await closeIncident(db, {
      id: incident.id,
      actor: "chef",
      handOverTo: uhs1,
    });
    await reopenIncident(db, { id: incident.id, actor: "chef" });
    expect(await listHandedIncidents(db, op.id)).toEqual([]);
    expect((await getIncident(db, incident.id))?.status).not.toBe("closed");
  });

  it("refuses a Stelle that is no UHS", async () => {
    const { db, op, incident } = await setup();
    const posten = await createStation(db, {
      frameOperationId: op.id,
      name: "Posten",
      kind: "stelle",
      author: "anna",
    });
    await expect(
      closeIncident(db, {
        id: incident.id,
        actor: "chef",
        handOverTo: posten.id,
      }),
    ).rejects.toThrow("Stelle nicht gefunden.");
    expect((await getIncident(db, incident.id))?.status).not.toBe("closed");
  });
});

describe("finishHandedIncident", () => {
  it("lets only a UHS-Gerät of that UHS mark it done", async () => {
    const { db, op, uhs1, uhs2, incident } = await setup();
    await closeIncident(db, {
      id: incident.id,
      actor: "chef",
      handOverTo: uhs1,
    });
    const other = await findPatientDevice(db, await signInUhsDevice(db, uhs2));
    const own = await findPatientDevice(db, await signInUhsDevice(db, uhs1));
    if (!other || !own) throw new Error("kein Gerät");

    await expect(finishHandedIncident(db, other, incident.id)).rejects.toThrow(
      HANDOVER_NOT_FOUND,
    );
    await finishHandedIncident(db, own, incident.id);

    expect(await listHandedIncidents(db, op.id)).toEqual([]);
    await expect(finishHandedIncident(db, own, incident.id)).rejects.toThrow(
      HANDOVER_NOT_FOUND,
    );
  });
});
