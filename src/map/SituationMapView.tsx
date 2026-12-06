"use client";

import { Box, Modal, Stack } from "@mantine/core";
import { type RefObject, useEffect, useMemo, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { useNotifyingActionRunner } from "@/app/useNotifyingActionRunner";
import type { GeoHit } from "@/server/geocoder/geocoder";
import type { KmlSourceType } from "@/server/kml/kml-overlays";
import { trackColor } from "@/tracks/track";
import { AdvancedSymbolForm } from "./AdvancedSymbolForm";
import { AreaEditorModal } from "./AreaEditorModal";
import { AreasPanel } from "./AreasPanel";
import type { MapAdapterFactory } from "./adapter";
import type { AreaGeometry, AreaStyle } from "./area";
import type { SymbolComposition } from "./composition";
import type { ImagePlacement } from "./image-overlay";
import { LayersPanel } from "./LayersPanel";
import type { LocationServices } from "./location-services";
import { MapControls } from "./MapControls";
import { MapModeBands } from "./MapModeBands";
import { MapPanelSheet } from "./MapPanelSheet";
import { type MapPanel, MapPanelSwitch } from "./MapPanelSwitch";
import { SITUATION_MAP } from "./notification-sources";
import { type StatefulSymbol, toPlacedSymbols } from "./placed-symbols";
import { SearchBar } from "./SearchBar";
import {
  type PlacedSymbol,
  type RenderedArea,
  SituationMap,
  type SituationMapHandle,
} from "./SituationMap";
import type { TraccarActions } from "./SymbolDetailModal";
import { SymbolDetailModal } from "./SymbolDetailModal";
import { SymbolsPanel } from "./SymbolsPanel";
import { useAreaFlows } from "./useAreaFlows";
import { useEndModeWhenHidden } from "./useEndModeWhenHidden";
import { useImageOverlayEditing } from "./useImageOverlayEditing";
import { useMapFocus } from "./useMapFocus";
import { useMapMode } from "./useMapMode";
import { useMapSearch } from "./useMapSearch";
import { useSymbolPlacement } from "./useSymbolPlacement";
import { useTracks } from "./useTracks";
import type { LatLng, MapView, ViewExtent } from "./view";

export const MAP_LOADING = "Die Karte lädt noch. Bitte erneut versuchen.";

export interface WorkspaceSymbol extends StatefulSymbol {
  traccarDeviceId: number | null;
}

export interface WorkspaceKmlOverlay {
  id: string;
  name: string;
  sourceType: KmlSourceType;
  visible: boolean;
  content: string;
}

export interface WorkspaceImageOverlay {
  id: string;
  name: string;
  imageUrl: string;
  placement: ImagePlacement;
  aspect: number;
  visible: boolean;
}

/** Was die Lagekarte vom Arbeitsplatz bekommt: ihre Daten und Aktionen. */
export interface SituationMapViewProps {
  frameOperationId: string;
  frameOperationDefaultView: MapView | null;
  /** Der Standardausschnitt der Organisation, falls der Rahmeneinsatz keinen hat. */
  organizationDefaultView: MapView | null;
  tileUrl: string;
  symbols: WorkspaceSymbol[];
  onPlace: (
    composition: SymbolComposition,
    lat: number,
    lng: number,
  ) => Promise<ActionResult>;
  onMove: (id: string, lat: number, lng: number) => Promise<ActionResult>;
  onUpdate: (
    id: string,
    composition: SymbolComposition,
  ) => Promise<ActionResult>;
  onDelete: (id: string) => Promise<ActionResult>;
  /** Die Traccar-Actions; ohne eingerichtetes Traccar `null`. */
  traccar: TraccarActions | null;
  /** Adresssuche; mit `near` bevorzugt sie Treffer nahe diesem Punkt. */
  onGeocode: (
    query: string,
    near?: { lat: number; lng: number },
  ) => Promise<GeoHit[]>;
  geocoderAttribution: string;
  /** What3Words und die nächste Adresse für die Standortanzeige und die Suche. */
  locationServices: LocationServices;
  areas: RenderedArea[];
  onCreateArea: (
    geometry: AreaGeometry,
  ) => Promise<ActionResult & { id?: string }>;
  onUpdateAreaStyle: (id: string, style: AreaStyle) => Promise<ActionResult>;
  onUpdateAreaGeometry: (
    id: string,
    geometry: AreaGeometry,
  ) => Promise<ActionResult>;
  onDeleteArea: (id: string) => Promise<ActionResult>;
  kmlOverlays: WorkspaceKmlOverlay[];
  onAddKmlFile: (name: string, content: string) => Promise<ActionResult>;
  onAddKmlUrl: (name: string, url: string) => Promise<ActionResult>;
  onSetKmlVisibility: (id: string, visible: boolean) => Promise<ActionResult>;
  onReloadKml: (id: string) => Promise<ActionResult>;
  onRemoveKml: (id: string) => Promise<ActionResult>;
  imageOverlays: WorkspaceImageOverlay[];
  onAddImage: (file: File, view: ViewExtent) => Promise<ActionResult>;
  onUpdateImagePlacement: (
    id: string,
    placement: ImagePlacement,
  ) => Promise<ActionResult>;
  onReplaceImage: (id: string, file: File) => Promise<ActionResult>;
  onSetImageVisibility: (id: string, visible: boolean) => Promise<ActionResult>;
  onDeleteImage: (id: string) => Promise<ActionResult>;
  /** Für Tests injizierbar. */
  factory?: MapAdapterFactory;
}

/**
 * Die Lagekarte des Arbeitsplatzes: die Karte mit Suche, Modus-Band und
 * Kartenknöpfen, das Kartenpanel mit seiner Reihe und die Dialoge zu
 * Kartenzeichen und Bereichen. Bleibt gemountet, wenn die Karte verborgen ist;
 * verschwindet sie, endet jeder Karten-Modus.
 */
export function SituationMapView({
  frameOperationId,
  frameOperationDefaultView,
  organizationDefaultView,
  tileUrl,
  symbols,
  onPlace,
  onMove,
  onUpdate,
  onDelete,
  traccar,
  onGeocode,
  geocoderAttribution,
  locationServices,
  areas,
  onCreateArea,
  onUpdateAreaStyle,
  onUpdateAreaGeometry,
  onDeleteArea,
  kmlOverlays,
  onAddKmlFile,
  onAddKmlUrl,
  onSetKmlVisibility,
  onReloadKml,
  onRemoveKml,
  imageOverlays,
  onAddImage,
  onUpdateImagePlacement,
  onReplaceImage,
  onSetImageVisibility,
  onDeleteImage,
  factory,
  mapRef,
  isDesktop,
  mapShown,
  shownPanel,
  panelSwitchShown,
  onSelectPanel,
  onCloseSheet,
  closeSheetOnPhone,
  now,
  onOpenIncident,
  onCreateIncidentAt,
  focusRequest = null,
  locked = false,
  onToggleLock,
}: SituationMapViewProps & {
  mapRef: RefObject<SituationMapHandle | null>;
  isDesktop: boolean | null;
  mapShown: boolean;
  shownPanel: MapPanel | null;
  panelSwitchShown: boolean;
  onSelectPanel: (panel: MapPanel) => void;
  onCloseSheet: () => void;
  closeSheetOnPhone: () => void;
  now: number;
  /** Öffnet einen Einsatz – ein Klick auf die Stecknadel seiner Einsatzstelle. */
  onOpenIncident?: (number: number) => void;
  /** „Einsatz hier anlegen“ in der Standortanzeige; ohne gibt es den Knopf nicht. */
  onCreateIncidentAt?: (position: LatLng) => void;
  /**
   * Ein Punkt, den die Karte von außen ins Bild bringen soll (Kartenfenster:
   * Auswahl im Hauptfenster). Jedes neue Objekt springt, auch an dieselbe Stelle.
   */
  focusRequest?: LatLng | null;
  /** Gesperrt springt die Karte nicht auf `focusRequest` (Schloss). */
  locked?: boolean;
  /** Schloss in den Kartenknöpfen; ohne gibt es keines. */
  onToggleLock?: () => void;
}) {
  const [tracksShown, setTracksShown] = useState(false);
  // Die Kartenzeichen ändern sich mit jeder Position: Anlass, die Spuren neu zu holen.
  const tracks = useTracks(frameOperationId, tracksShown, symbols);
  const coloredTracks = useMemo(
    () => tracks.map((track, i) => ({ ...track, color: trackColor(i) })),
    [tracks],
  );
  const trackSpecs = useMemo(
    () =>
      coloredTracks.map((t) => ({
        id: t.mapSymbolId,
        color: t.color,
        points: t.points,
      })),
    [coloredTracks],
  );
  const { run: runMapAction, closeError: closeMapError } =
    useNotifyingActionRunner(SITUATION_MAP);
  const mode = useMapMode({ onTransition: closeMapError });
  const { editingImageId, drawShape, movingCircleId } = mode;
  useEndModeWhenHidden(mapShown, mode.endForHiddenMap);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const imageEditing = useImageOverlayEditing({
    imageOverlays,
    mode,
    onUpdateImagePlacement,
    onReplaceImage,
    onDeleteImage,
    restoreImagePlacement: (id) => mapRef.current?.restoreImagePlacement(id),
  });
  const { focusTarget, jumpTo, returnToDefaultView } = useMapFocus(
    frameOperationDefaultView,
  );
  // Ein Sprung von außen wartet, solange auf der Karte gezeichnet, platziert
  // oder verschoben wird, damit niemandem die Karte unter der Maus wegläuft;
  // mit geschlossenem Schloss entfällt er.
  const busy =
    mode.armedQuickId !== null ||
    mode.armedCustom !== null ||
    mode.editingImageId !== null ||
    mode.drawShape !== null ||
    mode.movingCircleId !== null;
  const [pendingFocus, setPendingFocus] = useState<LatLng | null>(null);
  useEffect(() => {
    if (focusRequest) setPendingFocus(focusRequest);
  }, [focusRequest]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: springt nur bei einer neuen Anfrage, nicht bei jedem neuen jumpTo.
  useEffect(() => {
    if (!pendingFocus || busy) return;
    if (!locked) jumpTo(pendingFocus.lat, pendingFocus.lng);
    setPendingFocus(null);
  }, [pendingFocus, busy, locked]);
  const search = useMapSearch(
    symbols,
    onGeocode,
    jumpTo,
    locationServices.what3words?.positionOf ?? null,
  );
  const areaFlows = useAreaFlows({
    areas,
    mapRef,
    mode,
    runMapAction,
    closeSheetOnPhone,
    onCreateArea,
    onUpdateAreaGeometry,
  });
  const symbolPlacement = useSymbolPlacement({
    mode,
    runMapAction,
    closeSheetOnPhone,
    onPlace,
  });
  const selected = symbols.find((s) => s.id === selectedId) ?? null;

  const placed = useMemo<PlacedSymbol[]>(
    () => toPlacedSymbols(symbols, now),
    [symbols, now],
  );
  const jumpFromPanel = (lat: number, lng: number) => {
    jumpTo(lat, lng);
    closeSheetOnPhone();
  };
  const startEditImage = (id: string) => {
    imageEditing.startEditImage(id);
    closeSheetOnPhone();
  };
  const addImage = async (file: File): Promise<ActionResult> => {
    const view = mapRef.current?.getViewExtent();
    if (!view) return { error: MAP_LOADING };
    return onAddImage(file, view);
  };

  return (
    <>
      <Box
        className="map-view"
        data-view="map"
        data-panel-open={shownPanel ? "" : undefined}
        data-panel-switch={panelSwitchShown ? "" : undefined}
        // Inline, damit es jede Klasse schlägt (auch die Regel für unbekannte Breite).
        style={{
          display: mapShown ? undefined : "none",
        }}
      >
        <Box className="map-area">
          <SituationMap
            ref={mapRef}
            frameOperationId={frameOperationId}
            frameOperationDefaultView={frameOperationDefaultView}
            organizationDefaultView={organizationDefaultView}
            tileUrl={tileUrl}
            symbols={placed}
            armedComposition={symbolPlacement.armedComposition}
            onPlace={symbolPlacement.placeSymbolAt}
            onMove={(id, lat, lng) =>
              void runMapAction(() => onMove(id, lat, lng))
            }
            onSelect={(id) => {
              // Die Stecknadel einer selbst angelegten Einsatzstelle öffnet
              // ihren Einsatz; bearbeiten lässt sie sich über die Liste.
              const incident = symbols.find((s) => s.id === id)?.incident;
              if (incident?.ownsSite && onOpenIncident) {
                onOpenIncident(incident.number);
              } else {
                setSelectedId(id);
              }
            }}
            focusTarget={focusTarget}
            areas={areas}
            drawShape={drawShape}
            onDrawComplete={areaFlows.handleDrawComplete}
            kmlOverlays={kmlOverlays}
            tracks={trackSpecs}
            imageOverlays={imageOverlays}
            editingImageId={editingImageId}
            onEditImagePlacement={imageEditing.saveImagePlacement}
            movingCircleId={movingCircleId}
            searchHit={search.searchHit}
            locationServices={locationServices}
            onCreateIncidentAt={onCreateIncidentAt}
            factory={factory}
          />
          {movingCircleId && (
            <Box className="map-crosshair" aria-hidden="true" />
          )}
          <Box className="map-search">
            <Stack gap={8}>
              <SearchBar
                query={search.query}
                onQueryChange={search.setQuery}
                objectResults={search.objectResults}
                addressResults={search.addressResults}
                coordinateResult={search.coordinateResult}
                what3words={search.what3words}
                attribution={geocoderAttribution}
                onChooseAddress={search.chooseAddress}
                onChooseObject={search.chooseObject}
              />
              <MapModeBands
                placingSymbol={symbolPlacement.armedComposition !== null}
                drawingArea={drawShape !== null}
                movingCircle={movingCircleId !== null}
                editingImage={editingImageId !== null}
                onEndMode={
                  editingImageId ? imageEditing.finishEdit : mode.reset
                }
                onSetCircleHere={areaFlows.setCircleHere}
                circleMoveSaving={areaFlows.circleMoveSaving}
              />
            </Stack>
          </Box>
          <MapControls
            onReturnToDefault={returnToDefaultView}
            canReturnToDefault={frameOperationDefaultView !== null}
            locked={locked}
            onToggleLock={onToggleLock}
          />
        </Box>

        {shownPanel && (
          <MapPanelSheet
            panel={shownPanel}
            onClose={isDesktop ? undefined : onCloseSheet}
          >
            {shownPanel === "symbols" && (
              <SymbolsPanel
                symbols={symbols}
                placed={placed}
                armedQuickId={mode.armedQuickId}
                onArmQuick={symbolPlacement.armQuickSymbol}
                onOpenAdvanced={symbolPlacement.openAdvanced}
                onJump={jumpFromPanel}
                onEdit={setSelectedId}
                onCopy={symbolPlacement.copySymbol}
              />
            )}
            {shownPanel === "areas" && (
              <AreasPanel
                areas={areas}
                drawShape={drawShape}
                onToggleDraw={areaFlows.toggleAreaDraw}
                onJump={jumpFromPanel}
                onEdit={areaFlows.selectArea}
              />
            )}
            {shownPanel === "layers" && (
              <LayersPanel
                tracks={{
                  shown: tracksShown,
                  onToggle: setTracksShown,
                  tracks: coloredTracks,
                  gpxUrl: traccar
                    ? `/rahmeneinsaetze/${frameOperationId}/spuren/gpx`
                    : null,
                }}
                kmlOverlays={kmlOverlays}
                onAddKmlFile={onAddKmlFile}
                onAddKmlUrl={onAddKmlUrl}
                onSetKmlVisibility={onSetKmlVisibility}
                onReloadKml={onReloadKml}
                onRemoveKml={onRemoveKml}
                imageOverlays={imageOverlays}
                editingImageId={editingImageId}
                onAddImage={addImage}
                onSetImageVisibility={onSetImageVisibility}
                onEditImage={startEditImage}
                imageEditing={imageEditing}
                getViewExtent={() => mapRef.current?.getViewExtent() ?? null}
              />
            )}
          </MapPanelSheet>
        )}

        {panelSwitchShown && (
          <MapPanelSwitch shownPanel={shownPanel} onSelect={onSelectPanel} />
        )}
      </Box>

      <AreaEditorModal
        area={areaFlows.selectedArea}
        onClose={() => areaFlows.selectArea(null)}
        onUpdateAreaStyle={onUpdateAreaStyle}
        onUpdateAreaGeometry={onUpdateAreaGeometry}
        onDeleteArea={onDeleteArea}
        onRedraw={areaFlows.startRedraw}
        onMoveCircle={areaFlows.startMoveCircle}
      />

      <Modal
        opened={symbolPlacement.advancedOpened}
        onClose={symbolPlacement.closeAdvanced}
        title="Kartenzeichen zusammensetzen"
      >
        <AdvancedSymbolForm
          submitLabel="Platzieren"
          onSubmit={symbolPlacement.armAdvanced}
        />
      </Modal>

      <SymbolDetailModal
        symbol={selected}
        onClose={() => setSelectedId(null)}
        onUpdate={onUpdate}
        onDelete={onDelete}
        traccar={traccar}
      />
    </>
  );
}
