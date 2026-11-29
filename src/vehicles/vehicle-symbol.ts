import type { SymbolComposition } from "@/map/composition";
import { QUICK_SELECT } from "@/map/quick-select";

const quick = (id: string): SymbolComposition => {
  const item = QUICK_SELECT.find((q) => q.id === id);
  if (!item) throw new Error(`Schnellauswahl „${id}“ fehlt.`);
  return item.composition;
};

/** Standardzeichen je Fahrzeugtyp, wenn die Stammdaten keines nennen. */
const BY_TYPE: Record<string, () => SymbolComposition> = {
  KTW: () => quick("ktw"),
  RTW: () => quick("rtw-hilfsorganisation"),
  NEF: () => quick("nef"),
  "GW-San": () => quick("gw-san"),
};

const ANY_VEHICLE: SymbolComposition = {
  grundzeichen: "kraftfahrzeug-landgebunden",
  organisation: "hilfsorganisation",
};

/**
 * Das Zeichen für ein neues Kartenzeichen eines eingesetzten Fahrzeugs: sein
 * Zeichen aus den Stammdaten, sonst eines nach Typ, beschriftet mit dem
 * Funkrufnamen.
 */
export function vehicleSymbolComposition(vehicle: {
  callSign: string;
  vehicleType: string;
  composition: SymbolComposition | null;
}): SymbolComposition {
  const base =
    vehicle.composition ?? BY_TYPE[vehicle.vehicleType]?.() ?? ANY_VEHICLE;
  return { ...base, text: vehicle.callSign };
}
