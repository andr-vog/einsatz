import { describe, expect, it } from "vitest";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import { saveNote } from "@/server/notes/frame-operation-notes";
import { deployForeignVehicleDirect } from "@/server/vehicles/frame-operation-vehicles";
import { freshDb } from "@/test/db";
import { aHelperAccount } from "@/test/patient-device";
import { myService } from "./my-service";

describe("myService", () => {
  it("names the vehicle, the own function, the colleagues and the note", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const rtw = await deployForeignVehicleDirect(db, {
      frameOperationId: op.id,
      vehicle: {
        callSign: "RTW 1/83-1",
        vehicleType: "RTW",
        crew: { leaders: 0, subLeaders: 1, crew: 1 },
      },
      actor: "anna",
    });
    const me = await aHelperAccount(db, op.id, rtw.id, "Max Muster");
    const lea = await aHelperAccount(db, op.id, rtw.id, "Lea Lang");
    await db.query(
      "UPDATE assignments SET function = 'fahrzeugfuehrer', strength = 'UF' WHERE user_id = $1",
      [lea.userId],
    );
    await saveNote(db, {
      frameOperationId: op.id,
      text: "Kanal 2, Treffpunkt Rathaus",
      actor: "chef",
    });

    expect(await myService(db, me.userId)).toEqual([
      {
        frameOperationId: op.id,
        frameOperationName: "Stadtlauf",
        since: expect.any(Date),
        assignment: {
          place: "fahrzeug",
          placeName: "RTW 1/83-1",
          functionLabel: "Helfer",
          colleagues: [{ name: "Lea Lang", functionLabel: "Fahrzeugführer" }],
        },
        note: "Kanal 2, Treffpunkt Rathaus",
      },
    ]);
  });

  it("shows a present helper without assignment, and nothing of a closed Rahmeneinsatz", async () => {
    const db = await freshDb();
    const op = await createFrameOperation(db, { name: "Stadtlauf" });
    const me = await aHelperAccount(db, op.id);
    await db.query(
      "UPDATE assignments SET ended_at = now(), ended_by = 'chef'",
    );

    expect(await myService(db, me.userId)).toMatchObject([
      { frameOperationName: "Stadtlauf", assignment: null, note: null },
    ]);

    await db.query(
      "UPDATE frame_operations SET status = 'closed', closed_at = now()",
    );
    expect(await myService(db, me.userId)).toEqual([]);
  });
});
