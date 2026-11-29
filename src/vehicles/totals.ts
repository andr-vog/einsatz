import type { Crew } from "@/masterdata/master-data";
import { FMS_STATES } from "./fms";

/** Was die Summen von einem eingesetzten Fahrzeug brauchen. */
export interface CountedVehicle {
  status: number;
  crew: Crew;
}

export interface VehicleTotalRow {
  status: number;
  vehicles: number;
  crew: Crew;
}

export interface VehicleTotals {
  /** Je vorkommendem Status eine Zeile, in FMS-Reihenfolge. */
  byStatus: VehicleTotalRow[];
  total: { vehicles: number; crew: Crew };
}

const noCrew = (): Crew => ({ leaders: 0, subLeaders: 0, crew: 0 });

const add = (sum: Crew, crew: Crew): Crew => ({
  leaders: sum.leaders + crew.leaders,
  subLeaders: sum.subLeaders + crew.subLeaders,
  crew: sum.crew + crew.crew,
});

/**
 * Fahrzeuge je Status und ihre Besatzung als F/UF/E zusammengezählt, dazu
 * die Summe über alle. Getrennt von der Summe der Stärkemeldungen: Beide
 * stehen nebeneinander, zusammengezählt werden sie nie.
 */
export function vehicleTotals(vehicles: CountedVehicle[]): VehicleTotals {
  const rows = new Map<number, VehicleTotalRow>();
  for (const { status, crew } of vehicles) {
    const row = rows.get(status) ?? { status, vehicles: 0, crew: noCrew() };
    rows.set(status, {
      status,
      vehicles: row.vehicles + 1,
      crew: add(row.crew, crew),
    });
  }
  const order = (status: number) =>
    (FMS_STATES as readonly number[]).indexOf(status);
  return {
    byStatus: [...rows.values()].sort(
      (a, b) => order(a.status) - order(b.status),
    ),
    total: {
      vehicles: vehicles.length,
      crew: vehicles.reduce((sum, v) => add(sum, v.crew), noCrew()),
    },
  };
}
