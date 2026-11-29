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
 * Fahrzeuge je Status, dazu ihre Zahl und ihre Besatzung als F/UF/E über
 * alle. Getrennt von der Summe der Stärkemeldungen: Beide stehen
 * nebeneinander, zusammengezählt werden sie nie.
 */
export function vehicleTotals(vehicles: CountedVehicle[]): VehicleTotals {
  const rows = new Map<number, VehicleTotalRow>();
  for (const { status } of vehicles) {
    rows.set(status, {
      status,
      vehicles: (rows.get(status)?.vehicles ?? 0) + 1,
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
