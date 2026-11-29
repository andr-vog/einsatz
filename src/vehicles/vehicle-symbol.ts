import type { SymbolComposition } from "@/map/composition";

/**
 * Das Zeichen für ein neues Kartenzeichen eines eingesetzten Fahrzeugs: sein
 * Zeichen aus den Stammdaten, beschriftet mit dem Funkrufnamen. Ohne Zeichen
 * in den Stammdaten bekommt auch das Kartenzeichen keines; dann steht der
 * Funkrufname als Kasten auf der Karte.
 */
export function vehicleSymbolComposition(vehicle: {
  callSign: string;
  composition: SymbolComposition | null;
}): SymbolComposition {
  return { ...(vehicle.composition ?? {}), text: vehicle.callSign };
}
