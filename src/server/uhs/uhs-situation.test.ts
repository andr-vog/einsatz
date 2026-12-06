import { describe, expect, it } from "vitest";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { closeIncident, createIncident } from "@/server/incidents/incidents";
import { announceRecord } from "@/server/patient-records/announcements";
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { placeRecord } from "@/server/patient-records/placements";
import { createRecord } from "@/server/patient-records/records";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import {
  aUhs,
  signInHelperDevice,
  signInUhsDevice,
  testPatientContext,
} from "@/test/patient-device";
import { listUhsSections } from "./uhs-sections";
import { loadUhsOccupancy } from "./uhs-situation";

describe("loadUhsOccupancy", () => {
  it("counts per UHS the patients, the entrance and each section, also an empty UHS", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const uhs1 = await aUhs(db, op.id);
    const uhs2 = await aUhs(db, op.id, "UHS 2");
    await createStation(db, {
      frameOperationId: op.id,
      name: "Stelle",
      author: "anna",
    });
    const device = await findPatientDevice(db, await signInUhsDevice(db, uhs1));
    if (!device) throw new Error("kein Gerät");
    const ctx = testPatientContext(db);
    const a = await createRecord(ctx, device, { kind: "patientenprotokoll" });
    await createRecord(ctx, device, { kind: "patientenprotokoll" });
    const liegend = (await listUhsSections(db, op.id)).find(
      (s) => s.stationId === uhs1 && s.name === "Behandlung liegend",
    );
    await placeRecord(ctx, device, a.id, liegend?.id ?? "");
    const helper = await findPatientDevice(
      db,
      await signInHelperDevice(db, op.id),
    );
    if (!helper) throw new Error("kein Gerät");
    const coming = await createRecord(ctx, helper, {
      kind: "einfaches-ereignis",
    });
    await announceRecord(ctx, helper, coming.id, { stationId: uhs1 });
    const incident = await createIncident(db, {
      frameOperationId: op.id,
      title: "Läufer km 23",
      actor: "anna",
    });
    await closeIncident(db, {
      id: incident.id,
      actor: "chef",
      handOverTo: uhs1,
    });

    const occupancy = await loadUhsOccupancy(db, db, op.id);

    expect([...occupancy.keys()].toSorted()).toEqual([uhs1, uhs2].toSorted());
    expect(occupancy.get(uhs1)).toMatchObject({
      name: "UHS 1",
      patients: 2,
      announced: 2,
      entrance: 1,
      sections: expect.arrayContaining([
        { name: "Behandlung liegend", count: 1, places: 4 },
        { name: "Sichtung", count: 0, places: null },
      ]),
    });
    expect(occupancy.get(uhs2)?.patients).toBe(0);
  });

  it("is empty without the Patientenprotokoll", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    await aUhs(db, op.id);
    expect((await loadUhsOccupancy(db, null, op.id)).size).toBe(0);
  });
});
