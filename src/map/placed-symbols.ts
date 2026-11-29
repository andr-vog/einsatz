import {
  incidentSymbolDetail,
  incidentSymbolLabel,
  type SymbolIncident,
} from "@/incidents/incident";
import type { PositionSource } from "@/server/mapsymbols/map-symbols";
import type { SymbolComposition } from "./composition";
import { liveState } from "./live-state";
import type { PlacedSymbol } from "./SituationMap";
import { isStale } from "./staleness";
import type { SymbolVehicle } from "./symbol-label";
import { renderSymbolDataUrl } from "./tactical-symbol";

const STALE_OPACITY = 0.4;

/** Ein Kartenzeichen mit Zustand für die Darstellung (Komposition + Positionsquelle/Meldezeit). */
export interface StatefulSymbol {
  id: string;
  lat: number;
  lng: number;
  composition: SymbolComposition;
  positionSource: PositionSource;
  reportedAt: Date | null;
  /** Ein mit dem Kartenzeichen verknüpftes eingesetztes Fahrzeug. */
  vehicle?: SymbolVehicle | null;
  /** Der Einsatz, dessen Einsatzstelle das Kartenzeichen ist. */
  incident?: SymbolIncident | null;
}

/**
 * Bildet Kartenzeichen auf darstellbare Marker ab: Icon aus der Komposition,
 * veraltete und abgeschlossene Einsatzstellen ausgegraut, mit Live-Punkt und
 * dem Status eines verknüpften Fahrzeugs am Label, an einer Einsatzstelle
 * mit dem Einsatz und darunter seinen Fahrzeugen.
 */
export function toPlacedSymbols(
  symbols: StatefulSymbol[],
  now: number,
): PlacedSymbol[] {
  return symbols.map((s) => ({
    id: s.id,
    lat: s.lat,
    lng: s.lng,
    iconUrl: renderSymbolDataUrl(s.composition),
    label: incidentSymbolLabel(s.composition.text, s.incident),
    detail: incidentSymbolDetail(s.incident),
    opacity:
      isStale(s.positionSource, s.reportedAt, now) || s.incident?.closed
        ? STALE_OPACITY
        : 1,
    live: liveState(s.positionSource, s.reportedAt, now),
    vehicle: s.vehicle ?? null,
  }));
}
