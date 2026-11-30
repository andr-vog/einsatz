"use client";

import "./situation-workspace.css";
import { Alert, Box } from "@mantine/core";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import type {
  IncidentFormValues,
  LocateResult,
} from "@/incidents/IncidentForm";
import {
  IncidentPanel,
  type IncidentPanelProps,
  type IncidentView,
} from "@/incidents/IncidentPanel";
import {
  type IncidentSite,
  siteHitNear,
  withClosedIncidents,
} from "@/incidents/incident";
import { locateSite } from "@/incidents/locate-site";
import type { EntryContent } from "@/journal/entry-route";
import type { JournalEntryView } from "@/journal/JournalEntry";
import { JournalPanel } from "@/journal/JournalPanel";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";
import type { GeoHit } from "@/server/geocoder/geocoder";
import { type StationView, StrengthPanel } from "@/strength/StrengthPanel";
import type { StrengthValues } from "@/strength/strength";
import { totalOf } from "@/strength/total";
import { VehiclePanel, type VehiclePanelProps } from "@/vehicles/VehiclePanel";
import type { FrameOperationLogItem } from "./FrameOperationLogPanel";
import { freePosition } from "./free-position";
import { LageansichtShell } from "./LageansichtShell";
import {
  SIDEBAR_WIDTH_VARIABLE,
  WIDE_SIDEBAR_WIDTH,
} from "./lageansicht-sizes";
import { liveState } from "./live-state";
import { MainViewBar } from "./MainViewBar";
import type { MemberPanelProps } from "./MemberPanel";
import { closeLageansichtNotifications } from "./notification-sources";
import type { SituationMapHandle } from "./SituationMap";
import {
  MAP_LOADING,
  SituationMapView,
  type SituationMapViewProps,
} from "./SituationMapView";
import { symbolChoiceLabel } from "./symbol-choice";
import {
  type LiveConnection,
  useFrameOperationEvents,
} from "./useFrameOperationEvents";
import { useMainView } from "./useMainView";
import { useStalenessClock } from "./useStalenessClock";
import { useUploads } from "./useUploads";
import type { ViewLinkItem } from "./ViewLinkPanel";
import { chooseInitialView, type LatLng, type MapView } from "./view";

/** Die Uploads baut die Lageansicht selbst; sie laufen über Route Handler. */
type UploadProps = "onAddKmlFile" | "onAddImage" | "onReplaceImage";

export interface SituationWorkspaceProps
  extends Omit<SituationMapViewProps, UploadProps> {
  frameOperationName: string;
  status: FrameOperationStatus;
  /** Der geplante Beginn einer Vorbereitung (ISO), falls angegeben. */
  plannedStart?: string | null;
  /** Abgeschlossen, ohne je eröffnet worden zu sein. */
  notConducted?: boolean;
  /** Wo das Archiv-PDF eines abgeschlossenen liegt; ohne Archiv null. */
  archiveUrl?: string | null;
  /** „Dienst eröffnen“ einer Vorbereitung; nur für Admin und Führung. */
  onOpenService?: (() => Promise<ActionResult>) | null;
  /**
   * Ein Einzeleinsatz: ein ETB, keine Einsätze-Ansicht, Fahrzeuge werden dem
   * einen Einsatz hinzugefügt und aus ihm entfernt.
   */
  single?: boolean;
  /** „Zum Rahmeneinsatz erweitern“; nur für Admin und Führung. */
  onExpand?: (() => Promise<ActionResult>) | null;
  /** Ändert den geplanten Beginn einer Vorbereitung; nur für Admin und Führung. */
  onChangePlannedStart?:
    | ((plannedStart: string) => Promise<ActionResult>)
    | null;
  /** Nutzername des angemeldeten Nutzers; eigene ETB-Einträge zählen nicht als neu. */
  currentUsername: string;
  viewLinks: ViewLinkItem[];
  onCreateViewLink: (label: string) => Promise<ActionResult>;
  onDeleteViewLink: (id: string) => Promise<ActionResult>;
  frameOperationLog: FrameOperationLogItem[];
  /** Ansichtslinks verwalten nur Admin und Führung. */
  canShare?: boolean;
  /** Die Zuweisung von Mitarbeit, nur für Admin und Führung. */
  members?: MemberPanelProps | null;
  onSetDefaultView: (view: MapView) => Promise<ActionResult>;
  journalEntries: JournalEntryView[];
  /** Die Werte für Von und An eines neuen ETB-Eintrags und einer Korrektur. */
  correspondents: string[];
  onAddJournalEntry: (entry: EntryContent) => Promise<ActionResult>;
  onCorrectJournalEntry: (
    id: string,
    content: EntryContent,
  ) => Promise<ActionResult>;
  onAnnulJournalEntry: (id: string) => Promise<ActionResult>;
  stations: StationView[];
  onCreateStation: (name: string) => Promise<ActionResult>;
  onRenameStation: (id: string, name: string) => Promise<ActionResult>;
  onRecordStrengthReport: (
    stationId: string,
    values: StrengthValues,
  ) => Promise<ActionResult>;
  onReportTotalStrength: () => Promise<ActionResult>;
  onCorrectStrengthReport: (
    reportId: string,
    stationId: string,
    values: StrengthValues,
  ) => Promise<ActionResult>;
  onAnnulStrengthReport: (reportId: string) => Promise<ActionResult>;
  /**
   * Die Fahrzeug- und Kräfteübersicht; die Summe der Stellen und die Wahl
   * der Kartenzeichen ergänzt die Lageansicht, ein neues Kartenzeichen legt
   * sie in die Mitte des Kartenausschnitts.
   */
  vehicles: Omit<
    VehiclePanelProps,
    | "readOnly"
    | "symbols"
    | "stationsTotal"
    | "onCreateSymbol"
    | "incidents"
    | "onAssignIncident"
    | "onReturnToPool"
  > & {
    onCreateSymbol: (
      id: string,
      lat: number,
      lng: number,
    ) => Promise<ActionResult>;
  };
  /**
   * Die Einsätze unter dem Rahmeneinsatz; Fahrzeuge, Kartenzeichen,
   * Gesprächspartner und die Wahl einer neuen Einsatzstelle in der
   * Kartenmitte ergänzt die Lageansicht.
   */
  incidents: Pick<
    IncidentPanelProps,
    | "canLead"
    | "sections"
    | "onCreateSection"
    | "onRenameSection"
    | "onUpdate"
    | "onClose"
    | "onReopen"
    | "onAssign"
    | "onReturnToPool"
    | "onSetStatus"
    | "onRequestSpeech"
    | "onAddEntry"
    | "onCorrectEntry"
    | "onAnnulEntry"
  > & {
    incidents: IncidentView[];
    onCreate: (
      values: IncidentFormValues & {
        site: IncidentSite | null;
        sectionId: string | null;
        freeText: string | null;
      },
    ) => Promise<ActionResult>;
  };
  /** Für Tests injizierbar; sonst der echte SSE-Hook. */
  eventsHook?: (url: string, onChanged: () => void) => LiveConnection;
}

export function SituationWorkspace({
  frameOperationId,
  frameOperationName,
  status,
  plannedStart = null,
  notConducted = false,
  archiveUrl = null,
  onOpenService = null,
  onChangePlannedStart = null,
  single = false,
  onExpand = null,
  currentUsername,
  viewLinks,
  onCreateViewLink,
  onDeleteViewLink,
  frameOperationLog,
  canShare,
  members,
  onSetDefaultView,
  journalEntries,
  correspondents,
  onAddJournalEntry,
  onCorrectJournalEntry,
  onAnnulJournalEntry,
  stations,
  onCreateStation,
  onRenameStation,
  onRecordStrengthReport,
  onReportTotalStrength,
  onCorrectStrengthReport,
  onAnnulStrengthReport,
  vehicles,
  incidents,
  eventsHook = useFrameOperationEvents,
  ...mapProps
}: SituationWorkspaceProps) {
  const router = useRouter();
  // In der Vorbereitung gibt es noch kein ETB, also weder Stärke noch Einsätze.
  const planned = status === "planned";
  const { connected } = eventsHook(
    `/rahmeneinsaetze/${frameOperationId}/events`,
    () => router.refresh(),
  );
  useEffect(() => closeLageansichtNotifications, []);
  const uploads = useUploads(frameOperationId);
  const {
    isDesktop,
    mainView,
    selectMainView,
    newEtbEntries,
    newEntryRef,
    mapShown,
    shownPanel,
    panelSwitchShown,
    selectMapPanel,
    closeSheet,
    closeSheetOnPhone,
  } = useMainView({ journalEntries, currentUsername });
  const now = useStalenessClock();
  // „Abgeschlossene zeigen“: ohne verschwinden die eigenen Einsatzstellen
  // abgeschlossener Einsätze von der Lagekarte.
  const [showClosedIncidents, setShowClosedIncidents] = useState(false);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(
    null,
  );
  const openIncidents = incidents.incidents.filter((i) => !i.closed);
  // Ein geöffneter Einsatz verbreitert die Seitenleiste; die
  // Benachrichtigungen (im Root-Layout) rücken über die Variable mit.
  const wideSidebar = mainView === "incidents" && selectedIncidentId !== null;
  useEffect(() => {
    if (!wideSidebar) return;
    const style = document.documentElement.style;
    style.setProperty(SIDEBAR_WIDTH_VARIABLE, `${WIDE_SIDEBAR_WIDTH}px`);
    return () => {
      style.removeProperty(SIDEBAR_WIDTH_VARIABLE);
    };
  }, [wideSidebar]);
  const symbols = useMemo(
    () => withClosedIncidents(mapProps.symbols, showClosedIncidents),
    [mapProps.symbols, showClosedIncidents],
  );
  const mapRef = useRef<SituationMapHandle>(null);
  // Wohin ein neues Kartenzeichen eines Fahrzeugs kommt: in die Mitte des
  // Kartenausschnitts (sonst des Standardausschnitts), oder liegt dort schon
  // eines, auf den nächsten freien Platz daneben; verschieben lässt es sich
  // danach auf der Lagekarte.
  const symbolPosition = () =>
    freePosition(
      mapRef.current?.getView() ??
        chooseInitialView(
          null,
          mapProps.frameOperationDefaultView,
          mapProps.organizationDefaultView,
        ),
      mapProps.symbols,
    );
  // „Auf Karte suchen“ im Formular eines Einsatzes: die Adresssuche
  // bevorzugt Treffer nahe der Kartenmitte; einer weiter als 25 km von ihr
  // gilt als nicht gefunden. Ist keine Kartenmitte bekannt, gilt der
  // Standardausschnitt (des Rahmeneinsatzes, sonst der Organisation). Eine
  // What3Words-Adresse lösen What3Words und die Rückwärtssuche auf. Nur auf
  // Knopfdruck, sonst wird nichts gesucht.
  const searchAddress = async (address: string): Promise<LocateResult> => {
    const view =
      mapRef.current?.getView() ??
      chooseInitialView(
        null,
        mapProps.frameOperationDefaultView,
        mapProps.organizationDefaultView,
      );
    const centre = { lat: view.lat, lng: view.lng };
    let hits: GeoHit[] = [];
    try {
      hits = await mapProps.onGeocode(address, centre);
    } catch {
      hits = [];
    }
    const hit = siteHitNear(hits, centre);
    return hit
      ? { hit }
      : {
          error: `„${address}“ nicht im Umkreis von 25 km um die Kartenmitte gefunden.`,
        };
  };
  const { locationServices } = mapProps;
  const locateIncidentSite = (address: string) =>
    locateSite(address, {
      searchAddress,
      what3words: locationServices.what3words
        ? {
            positionOf: locationServices.what3words.positionOf,
            nearestAddress: locationServices.nearestAddress,
          }
        : null,
    });
  // „Einsatz hier anlegen“ aus der Standortanzeige: dieselben Regeln wie
  // „Neuer Einsatz“ (nicht in Vorbereitung, nicht abgeschlossen, nicht im
  // Einzeleinsatz); das Formular öffnet sich in der Ansicht „Einsätze“.
  const [newIncidentAt, setNewIncidentAt] = useState<LatLng | null>(null);
  const canCreateIncident = !single && !planned && status !== "closed";
  const createIncidentAt = (position: LatLng) => {
    selectMainView("incidents");
    setNewIncidentAt(position);
  };
  // Ein Klick auf die Stecknadel einer Einsatzstelle öffnet den Einsatz in
  // der Ansicht „Einsätze“ (am Desktop neben der Karte).
  const openIncident = (number: number) => {
    const incident = incidents.incidents.find((i) => i.number === number);
    if (!incident) return;
    setSelectedIncidentId(incident.id);
    selectMainView("incidents");
  };
  const saveDefaultView = async (): Promise<ActionResult> => {
    const view = mapRef.current?.getView();
    if (!view) return { error: MAP_LOADING };
    return onSetDefaultView(view);
  };

  const mainViewBar = (
    <MainViewBar
      activeView={mainView}
      onSelect={selectMainView}
      newEtbEntries={newEtbEntries}
      withoutIncidents={single}
    />
  );

  return (
    <LageansichtShell
      frameOperationName={frameOperationName}
      status={status}
      plannedStart={plannedStart}
      notConducted={notConducted}
      archiveUrl={archiveUrl}
      onOpenService={onOpenService}
      onChangePlannedStart={onChangePlannedStart}
      single={single}
      onExpand={onExpand}
      viewLinks={viewLinks}
      onCreateViewLink={onCreateViewLink}
      onDeleteViewLink={onDeleteViewLink}
      frameOperationLog={frameOperationLog}
      canShare={canShare}
      members={members}
      onSetDefaultView={saveDefaultView}
      setDefaultViewDisabled={!mapShown}
      navigation={mainViewBar}
      connected={connected}
    >
      <Box
        className="situation-workspace"
        data-incident-detail={wideSidebar ? "" : undefined}
        data-layout={isDesktop === null ? "unknown" : undefined}
      >
        <SituationMapView
          {...mapProps}
          symbols={symbols}
          {...uploads}
          frameOperationId={frameOperationId}
          mapRef={mapRef}
          isDesktop={isDesktop}
          mapShown={mapShown}
          shownPanel={shownPanel}
          panelSwitchShown={panelSwitchShown}
          onSelectPanel={selectMapPanel}
          onCloseSheet={closeSheet}
          closeSheetOnPhone={closeSheetOnPhone}
          now={now}
          onOpenIncident={single ? undefined : openIncident}
          onCreateIncidentAt={canCreateIncident ? createIncidentAt : undefined}
        />

        <Box
          className="etb-pane"
          data-view="etb"
          style={{
            flex: 1,
            minHeight: 0,
            display: mainView === "etb" ? undefined : "none",
          }}
          py="sm"
        >
          {planned && (
            <Alert color="orange" mb="sm">
              Der Dienst ist in Vorbereitung. Das ETB beginnt mit „Dienst
              eröffnen“.
            </Alert>
          )}
          <JournalPanel
            readOnly={planned}
            frameOperationId={frameOperationId}
            entries={journalEntries}
            correspondents={correspondents}
            onAdd={onAddJournalEntry}
            onCorrect={onCorrectJournalEntry}
            onAnnul={onAnnulJournalEntry}
            newEntryRef={newEntryRef}
            visible={mainView === "etb"}
          />
        </Box>

        <Box
          className="strength-pane"
          data-view="strength"
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            display: mainView === "strength" ? undefined : "none",
          }}
          py="sm"
        >
          {planned && (
            <Alert color="orange" mb="sm">
              Der Dienst ist in Vorbereitung. Stellen lassen sich schon anlegen;
              Stärkemeldungen beginnen mit „Dienst eröffnen“.
            </Alert>
          )}
          <StrengthPanel
            reportsLocked={planned}
            stations={stations}
            onCreateStation={onCreateStation}
            onRenameStation={onRenameStation}
            onRecordStrengthReport={onRecordStrengthReport}
            onReportTotalStrength={onReportTotalStrength}
            onCorrectStrengthReport={onCorrectStrengthReport}
            onAnnulStrengthReport={onAnnulStrengthReport}
            now={now}
          />
        </Box>

        <Box
          className="vehicles-pane"
          data-view="vehicles"
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            display: mainView === "vehicles" ? undefined : "none",
          }}
          py="sm"
        >
          <VehiclePanel
            {...vehicles}
            singleIncident={single}
            vehicles={vehicles.vehicles.map((v) => {
              const symbol = mapProps.symbols.find(
                (s) => s.id === v.mapSymbolId,
              );
              return {
                ...v,
                live: symbol
                  ? liveState(symbol.positionSource, symbol.reportedAt, now)
                  : "none",
              };
            })}
            readOnly={status === "closed"}
            symbols={mapProps.symbols.map((s) => ({
              id: s.id,
              label: symbolChoiceLabel(s),
            }))}
            stationsTotal={totalOf(stations.map((s) => s.reports))}
            onCreateSymbol={(id) => {
              const { lat, lng } = symbolPosition();
              return vehicles.onCreateSymbol(id, lat, lng);
            }}
            incidents={(single ? [] : openIncidents).map((i) => ({
              id: i.id,
              number: i.number,
              title: i.title,
              sectionName:
                incidents.sections.find((s) => s.id === i.sectionId)?.name ??
                null,
            }))}
            onAssignIncident={incidents.onAssign}
            onReturnToPool={incidents.onReturnToPool}
          />
        </Box>

        <Box
          className="incidents-pane"
          data-view="incidents"
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            display: mainView === "incidents" ? undefined : "none",
          }}
          py="sm"
        >
          <IncidentPanel
            {...incidents}
            vehicles={vehicles.vehicles.map((v) => ({
              ...v,
              incidentId: v.incidentId ?? null,
            }))}
            siteOptions={mapProps.symbols.map((s) => ({
              id: s.id,
              label: symbolChoiceLabel(s),
            }))}
            correspondents={correspondents}
            readOnly={status === "closed"}
            canCreate={!planned}
            showClosed={showClosedIncidents}
            onShowClosedChange={setShowClosedIncidents}
            selectedId={selectedIncidentId}
            onSelect={setSelectedIncidentId}
            onLocate={locateIncidentSite}
            newIncidentAt={newIncidentAt}
            onNewIncidentAtDone={() => setNewIncidentAt(null)}
            onCreate={({ site, ...values }) =>
              incidents.onCreate({
                ...values,
                // Ohne Suche kommt eine neue Einsatzstelle wie ein neues
                // Kartenzeichen eines Fahrzeugs in die Kartenmitte; ein
                // Treffer der Suche wird unverändert übernommen.
                site:
                  site === "none"
                    ? null
                    : site === "new"
                      ? symbolPosition()
                      : site,
              })
            }
          />
        </Box>

        <Box className="sidebar-bar">{mainViewBar}</Box>
      </Box>
    </LageansichtShell>
  );
}
