"use client";

import { useMemo } from "react";
import type { MapAdapterFactory } from "@/map/adapter";
import { toPlacedSymbols } from "@/map/placed-symbols";
import { SituationMap } from "@/map/SituationMap";
import { useStalenessClock } from "@/map/useStalenessClock";
import { FALLBACK_VIEW, type MapView } from "@/map/view";
import type { DashboardData } from "./data";
import type { MapSettings } from "./layout";

const EMPTY: never[] = [];

/** Der Ausschnitt, mit dem der Baustein „Lagekarte“ beginnt. */
export function mapViewOf(
  settings: MapSettings,
  map: DashboardData["map"],
): MapView {
  return (
    settings.view ??
    map.frameOperationDefaultView ??
    map.organizationDefaultView ??
    FALLBACK_VIEW
  );
}

/**
 * Der Baustein „Lagekarte“ (Spezifikation 23, Etappe 2): die Lagekarte nur
 * zum Ansehen, mit festem oder dem Standardausschnitt; ein Klick auf eine
 * Einsatzstelle öffnet den Einsatz im Hauptfenster. Verschieben und Zoomen
 * geht, gemerkt wird es nicht: Nach dem Neuladen steht der Ausschnitt wieder.
 */
export function MapWidget({
  settings,
  data,
  onOpenIncident,
  factory,
}: {
  settings: MapSettings;
  data: DashboardData;
  onOpenIncident: (number: number) => void;
  factory?: MapAdapterFactory;
}) {
  const { map } = data;
  const now = useStalenessClock();
  const symbols = useMemo(
    () => toPlacedSymbols(map.symbols, now),
    [map.symbols, now],
  );
  const view = mapViewOf(settings, map);
  const open = (id: string) => {
    const incident = map.symbols.find((s) => s.id === id)?.incident;
    if (incident && !incident.closed) onOpenIncident(incident.number);
  };
  return (
    <div className="dashboard-map">
      <SituationMap
        key={`${view.lat},${view.lng},${view.zoom}`}
        readOnly
        frameOperationId={data.frameOperation.id}
        frameOperationDefaultView={map.frameOperationDefaultView}
        organizationDefaultView={map.organizationDefaultView}
        initialView={view}
        tileUrl={map.tileUrl}
        symbols={symbols}
        areas={settings.areas ? map.areas : EMPTY}
        kmlOverlays={settings.overlays ? map.kmlOverlays : EMPTY}
        imageOverlays={settings.overlays ? map.imageOverlays : EMPTY}
        onSelect={open}
        factory={factory}
      />
    </div>
  );
}

/**
 * Wählt den festen Ausschnitt des Bausteins „Lagekarte“: eine kleine Karte,
 * deren Ausschnitt beim Verschieben übernommen wird.
 */
export function MapViewPicker({
  data,
  value,
  onChange,
  factory,
}: {
  data: DashboardData;
  value: MapView;
  onChange: (view: MapView) => void;
  factory?: MapAdapterFactory;
}) {
  const { map } = data;
  const now = useStalenessClock();
  const symbols = useMemo(
    () => toPlacedSymbols(map.symbols, now),
    [map.symbols, now],
  );
  return (
    <section
      className="dashboard-map dashboard-map--picker"
      aria-label="Karte für den Ausschnitt"
    >
      <SituationMap
        readOnly
        frameOperationId={data.frameOperation.id}
        frameOperationDefaultView={map.frameOperationDefaultView}
        organizationDefaultView={map.organizationDefaultView}
        initialView={value}
        onViewChange={onChange}
        tileUrl={map.tileUrl}
        symbols={symbols}
        areas={map.areas}
        factory={factory}
      />
    </section>
  );
}
