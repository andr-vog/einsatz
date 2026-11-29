import { describe, expect, it } from "vitest";
import { vehicleTotals } from "./totals";

const vehicle = (
  status: number,
  leaders: number,
  subLeaders: number,
  crew: number,
) => ({
  status,
  crew: { leaders, subLeaders, crew },
});

describe("vehicleTotals", () => {
  it("counts the vehicles per status in FMS order, and adds up the Besatzung of all", () => {
    const totals = vehicleTotals([
      vehicle(3, 0, 1, 2),
      vehicle(2, 1, 1, 2),
      vehicle(3, 0, 1, 1),
      vehicle(6, 0, 0, 2),
    ]);

    expect(totals.byStatus).toEqual([
      { status: 2, vehicles: 1 },
      { status: 3, vehicles: 2 },
      { status: 6, vehicles: 1 },
    ]);
    expect(totals.total).toEqual({
      vehicles: 4,
      crew: { leaders: 1, subLeaders: 3, crew: 7 },
    });
  });

  it("is empty without vehicles", () => {
    expect(vehicleTotals([])).toEqual({
      byStatus: [],
      total: { vehicles: 0, crew: { leaders: 0, subLeaders: 0, crew: 0 } },
    });
  });

  it("agrees with the single vehicles whatever their order", () => {
    const vehicles = [
      vehicle(1, 1, 0, 3),
      vehicle(4, 0, 2, 2),
      vehicle(1, 0, 0, 1),
    ];
    const a = vehicleTotals(vehicles);
    const b = vehicleTotals(vehicles.toReversed());
    expect(a).toEqual(b);
    const count = a.byStatus.reduce((n, row) => n + row.vehicles, 0);
    expect(count).toBe(a.total.vehicles);
  });
});
