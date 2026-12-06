import {
  incidentSymbolDetail,
  incidentSymbolLabel,
  type SymbolIncident,
} from "@/incidents/incident";
import type { PositionSource } from "@/server/mapsymbols/map-symbols";
import type { SymbolComposition } from "./composition";
import { liveState } from "./live-state";
import type { PlacedSymbol } from "./SituationMap";
import { sitePinDataUrl, sitePinState } from "./site-pin";
import { isStale } from "./staleness";
import type { SymbolVehicle } from "./symbol-label";
import { renderMapSymbol } from "./tactical-symbol";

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
  /** Der Bereitstellungsraum, dessen Kartenzeichen es ist (Spezifikation 19). */
  stagingRoom?: { name: string; vehicles: number } | null;
  /** Die UHS, deren Kartenzeichen es ist, mit ihrer Belegung (Spezifikation 22). */
  uhs?: { name: string; detail: string } | null;
}

/** „3 Fahrzeuge im Raum“ unter dem Kartenzeichen eines Bereitstellungsraums. */
const roomDetail = (room: { vehicles: number }) =>
  room.vehicles === 0
    ? "kein Fahrzeug im Raum"
    : `${room.vehicles} ${room.vehicles === 1 ? "Fahrzeug" : "Fahrzeuge"} im Raum`;

/**
 * Bildet Kartenzeichen auf darstellbare Marker ab: Icon aus der Komposition,
 * veraltete Kartenzeichen ausgegraut, mit Live-Punkt und dem Status eines
 * verknüpften Fahrzeugs am Label, an einer Einsatzstelle mit dem Einsatz und
 * darunter seinen Fahrzeugen. Eine selbst angelegte Einsatzstelle steht als
 * Stecknadel in der Farbe ihres Einsatzes da (statt „Anlass, Ereignis“); ein
 * gewähltes Kartenzeichen behält sein Zeichen und wird nach dem Abschluss
 * seines Einsatzes ausgegraut.
 */
export function toPlacedSymbols(
  symbols: StatefulSymbol[],
  now: number,
): PlacedSymbol[] {
  return symbols.map((s) => {
    const pin = s.incident?.ownsSite ? sitePinState(s.incident) : null;
    const stale = isStale(s.positionSource, s.reportedAt, now);
    const sign = pin ? null : renderMapSymbol(s.composition);
    return {
      id: s.id,
      lat: s.lat,
      lng: s.lng,
      iconUrl: pin ? sitePinDataUrl(pin) : (sign?.iconUrl ?? null),
      iconSize: sign?.iconSize,
      pin,
      // Ohne eigene Bezeichnung trägt das Zeichen eines Raums dessen Namen.
      label: incidentSymbolLabel(
        s.composition.text || s.stagingRoom?.name || s.uhs?.name,
        s.incident,
      ),
      detail:
        incidentSymbolDetail(s.incident) ??
        (s.stagingRoom ? roomDetail(s.stagingRoom) : undefined) ??
        s.uhs?.detail,
      opacity: stale || (!pin && s.incident?.closed) ? STALE_OPACITY : 1,
      live: liveState(s.positionSource, s.reportedAt, now),
      vehicle: s.vehicle ?? null,
    };
  });
}
