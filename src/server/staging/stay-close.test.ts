import { describe, expect, it } from "vitest";
import { insertFrameOperation } from "@/server/frame-operations/frame-operations";
import { listEntries } from "@/server/journal/journal";
import { createStation } from "@/server/strength/stations";
import { freshDb } from "@/test/db";
import { acceptVehicle } from "./staging-stays";
import { atTime, closeOpenStay } from "./stay-close";

describe("atTime", () => {
  it("names the time only when it is not now", () => {
    expect(atTime(new Date())).toBe("");
    expect(atTime(new Date("2026-12-02T13:05:00.000Z"))).toBe(" um 14:05");
  });
});

describe("closeOpenStay", () => {
  it("does nothing for a vehicle that is in no room", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });

    const closed = await db.transaction((tx) =>
      closeOpenStay(tx, {
        vehicle: {
          id: "00000000-0000-4000-8000-000000000000",
          frameOperationId: op.id,
          callSign: "RK 83/1",
        },
        departure: { kind: "entlassen" },
        actor: "anna",
      }),
    );

    expect(closed).toBe(false);
    expect(await listEntries(db, op.id)).toEqual([]);
  });

  it("closes the open stay and names room and target in the ETB", async () => {
    const db = await freshDb();
    const op = await insertFrameOperation(db, {
      name: "Lage",
      description: null,
    });
    const room = await createStation(db, {
      frameOperationId: op.id,
      name: "BR Nord",
      kind: "bereitstellungsraum",
      author: "anna",
    });
    const stay = await acceptVehicle(db, {
      frameOperationId: op.id,
      stationId: room.id,
      arrival: {
        callSign: "Florian 1/44",
        vehicleType: "LF 20",
        organizationalUnitName: null,
        crew: { leaders: 1, subLeaders: 1, crew: 7 },
        arrivedAt: null,
        contactName: null,
        contactPhone: null,
        note: null,
      },
      actor: "anna",
    });

    const closed = await db.transaction((tx) =>
      closeOpenStay(tx, {
        vehicle: {
          id: stay.vehicleId,
          frameOperationId: op.id,
          callSign: "Florian 1/44",
        },
        departure: { kind: "sonstiges", note: "zur Wache" },
        actor: "ben",
      }),
    );

    expect(closed).toBe(true);
    expect((await listEntries(db, op.id)).at(-1)).toMatchObject({
      text: "Florian 1/44 hat BR Nord verlassen: zur Wache",
      type: "fahrzeug-abgegangen",
      author: "ben",
    });
  });
});
