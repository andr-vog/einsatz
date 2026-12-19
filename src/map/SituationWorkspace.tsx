"use client";

import type {
  StartConflict,
  StartDecisions,
} from "@/server/frame-operations/frame-operation-lifecycle";
import "./situation-workspace.css";
import { Alert, Box } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";

import { useRouter } from "next/navigation";
import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { showActionError } from "@/app/action-notification";
import type { ActionResult } from "@/app/action-result";
import type {
  ArchiveMailInput,
  ArchiveMailPresetView,
} from "@/frame-operations/ArchiveMailDialog";
import {
  AssignmentPanel,
  type AssignmentPanelProps,
} from "@/helfer/AssignmentPanel";
import type { RegistrationPanelProps } from "@/helfer/RegistrationPanel";
import type {
  IncidentFormValues,
  LocateResult,
} from "@/incidents/IncidentForm";
import { IncidentMask } from "@/incidents/IncidentMask";
import {
  IncidentList,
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
import type { JournalTarget } from "@/journal/offline-queue";
import type { AddJournalEntry } from "@/journal/useOfflineJournal";
import { type SendQueuedEntry, useOfflineSync } from "@/journal/useOfflineSync";
import { registerServiceWorker } from "@/offline/service-worker";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";
import type { GeoHit } from "@/server/geocoder/geocoder";
import { StagingPanel, type StagingPanelProps } from "@/staging/StagingPanel";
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
import { type MainView, MainViewBar } from "./MainViewBar";
import { MainWindowMissing } from "./MainWindowMissing";
import {
  closeLageansichtNotifications,
  SITUATION_MAP,
} from "./notification-sources";
import { RowSplitter } from "./RowSplitter";
import { type HelpTopic, ShortHelp } from "./ShortHelp";
import { useBoundToMainWindow } from "./useBoundToMainWindow";
import { useLeaveGuard } from "./useLeaveGuard";
import { useMapLock } from "./useMapLock";
import { useWindowLink } from "./useWindowLink";
import {
  openDashboardWindow,
  openMapWindow,
  type WindowRole,
} from "./window-link";

/** Im Kartenfenster ohne Hauptfenster: wohin der Klick gehen müsste. */
export const NO_MAIN_WINDOW =
  "Kein Hauptfenster offen. Öffne die Lageansicht in einem zweiten Fenster.";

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
import { useReloadStalePage } from "./useReloadStalePage";
import { useStalenessClock } from "./useStalenessClock";
import { useUploads } from "./useUploads";
import type { CreateViewLinkResult, ViewLinkItem } from "./ViewLinkPanel";
import { chooseInitialView, type LatLng, type MapView } from "./view";

/** Die Reiter rechts im Raster des Hauptfensters (Spezifikation 18). */
const GRID_TABS: MainView[] = ["etb", "strength"];
/** Mit Bereitstellungsraum dazu der Reiter „Bereitstellung“. */
const GRID_TABS_WITH_STAGING: MainView[] = ["etb", "strength", "staging"];

/** Die Höhe der Einsatzleiste im Raster, in px; verstellbar, je Browser gemerkt. */
const INCIDENT_STRIP = { initial: 240, min: 120, max: 640 };

/** Die Uploads baut die Lageansicht selbst; sie laufen über Route Handler. */
type UploadProps = "onAddKmlFile" | "onAddImage" | "onReplaceImage";

export interface SituationWorkspaceProps
  extends Omit<SituationMapViewProps, UploadProps> {
  frameOperationName: string;
  /** „2026-014“, im Kopf vor dem Namen. */
  frameOperationNumber?: string | null;
  /** Übung/Test: im Kopf deutlich gekennzeichnet. */
  exercise?: boolean;
  status: FrameOperationStatus;
  /** Der geplante Beginn einer Vorbereitung (ISO), falls angegeben. */
  plannedStart?: string | null;
  /** Abgeschlossen, ohne je eröffnet worden zu sein. */
  notConducted?: boolean;
  /** Wo das Archiv-PDF eines abgeschlossenen liegt; ohne Archiv null. */
  archiveUrl?: string | null;
  /** Nach dem neuesten Archiv kam noch ein Nachtrag. */
  archiveOutdated?: boolean;
  /**
   * „Archiv per E-Mail senden“ (Admin und Führung, SMTP eingerichtet, Archiv
   * vorhanden); sonst null.
   */
  archiveMail?: {
    preset: ArchiveMailPresetView;
    onSend: (mail: ArchiveMailInput) => Promise<ActionResult>;
  } | null;
  /** Wo das ETB eines laufenden als PDF (Zwischenstand) liegt; sonst null. */
  interimPdfUrl?: string | null;
  /** Wo die Patientenprotokolle liegen; ohne Patientenprotokoll null. */
  patientsUrl?: string | null;
  /**
   * Hauptfenster (Lageansicht) oder Kartenfenster (nur die Lagekarte mit
   * ihrem Panel). Beide eines Rechners koppeln sich (Spezifikation 17).
   */
  windowRole?: WindowRole;
  /** „Dienst eröffnen“ einer Vorbereitung; nur für Admin und Führung. */
  onOpenService?: ((decisions: StartDecisions) => Promise<ActionResult>) | null;
  /** Was beim „Dienst eröffnen“ noch in einem anderen laufenden Rahmeneinsatz steckt. */
  startConflicts?: StartConflict[];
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
  /**
   * Die Bereitstellungsräume mit ihren Aufenthalten (Spezifikation 19); der
   * Reiter „Bereitstellung“ erscheint im Raster nur, wenn es einen gibt.
   */
  staging?: Omit<StagingPanelProps, "readOnly" | "incidents">;
  /**
   * Wann der Server diese Lage gerendert hat (ISO). Ist sie beim Öffnen älter
   * als `STALE_PAGE_MS` (useReloadStalePage), kam sie aus dem Offline-Speicher: dann sofort
   * neu laden, sobald Netz da ist. Ohne Verbindung ist sie der angezeigte Stand.
   */
  loadedAt?: string;
  /** Nutzername des angemeldeten Nutzers; eigene ETB-Einträge zählen nicht als neu. */
  currentUsername: string;
  viewLinks: ViewLinkItem[];
  onCreateViewLink: (
    label: string,
    validHours: number,
  ) => Promise<CreateViewLinkResult>;
  onRevokeViewLink: (id: string) => Promise<ActionResult>;
  /** Das technische Einsatzprotokoll; null für die Führungsassistenz. */
  frameOperationLog: FrameOperationLogItem[] | null;
  /** Ansichtslinks verwalten nur Admin und Führung. */
  canShare?: boolean;
  /** Registrierungs-QR und Anwesenheit der Helfer, nur für Admin und Führung. */
  registration?: RegistrationPanelProps | null;
  /** Die Einteilungstafel, nur für Admin und Führung. */
  assignment?: AssignmentPanelProps | null;
  onSetDefaultView: (view: MapView) => Promise<ActionResult>;
  journalEntries: JournalEntryView[];
  /** Die Werte für Von und An eines neuen ETB-Eintrags und einer Korrektur. */
  correspondents: string[];
  onAddJournalEntry: AddJournalEntry;
  /** Wohin ein neuer Eintrag im ETB der Lageansicht geht (beim Einzeleinsatz sein Einsatz). */
  journalTarget: JournalTarget;
  /** Sendet wartende Offline-Einträge nach, gleich aus welchem ETB. */
  onSendQueuedEntry: SendQueuedEntry;
  onCorrectJournalEntry: (
    id: string,
    content: EntryContent,
  ) => Promise<ActionResult>;
  onAnnulJournalEntry: (id: string) => Promise<ActionResult>;
  stations: StationView[];
  onCreateStation: (name: string) => Promise<ActionResult>;
  onRenameStation: (id: string, name: string) => Promise<ActionResult>;
  /** Verknüpft einen Bereitstellungsraum mit einem Kartenzeichen (Spezifikation 19). */
  onLinkStationSymbol?: (
    stationId: string,
    mapSymbolId: string | null,
  ) => Promise<ActionResult>;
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
    | "uhs"
    | "onReopen"
    | "onAssign"
    | "onReturnToPool"
    | "onSetStatus"
    | "onRequestSpeech"
    | "onAddEntry"
    | "onCorrectEntry"
    | "onAnnulEntry"
    | "patients"
    | "patientsUrl"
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
  frameOperationNumber = null,
  exercise = false,
  status,
  plannedStart = null,
  notConducted = false,
  archiveUrl = null,
  archiveOutdated = false,
  archiveMail = null,
  interimPdfUrl = null,
  patientsUrl = null,
  windowRole = "main",
  onOpenService = null,
  startConflicts = [],
  onChangePlannedStart = null,
  single = false,
  onExpand = null,
  currentUsername,
  loadedAt,
  staging,
  viewLinks,
  onCreateViewLink,
  onRevokeViewLink,
  frameOperationLog,
  canShare,
  registration,
  assignment,
  onSetDefaultView,
  journalEntries,
  correspondents,
  onAddJournalEntry,
  journalTarget,
  onSendQueuedEntry,
  onCorrectJournalEntry,
  onAnnulJournalEntry,
  stations,
  onCreateStation,
  onRenameStation,
  onLinkStationSymbol,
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
  const mapWindow = windowRole === "map";
  // In der Vorbereitung gibt es noch kein ETB, also weder Stärke noch Einsätze.
  const planned = status === "planned";
  const { connected, connecting } = eventsHook(
    `/rahmeneinsaetze/${frameOperationId}/events`,
    () => router.refresh(),
  );
  useEffect(() => closeLageansichtNotifications, []);
  // Offline-Modus: wartende ETB-Einträge nachsenden, das Kartenfenster nicht doppelt.
  useOfflineSync(currentUsername, onSendQueuedEntry, !mapWindow);
  useReloadStalePage(loadedAt, () => router.refresh());
  // Offline-Modus: Diese Lageansicht und ihre Kacheln bleiben ohne Netz da.
  useEffect(() => {
    void registerServiceWorker();
  }, []);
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
  } = useMainView({
    journalEntries,
    currentUsername,
    initialView: mapWindow ? "map" : "etb",
  });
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
  const wideSidebar =
    (mainView === "incidents" && selectedIncidentId !== null) ||
    // Die Einteilungstafel braucht Platz für mehrere Spalten.
    mainView === "einteilung";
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
    if (!grid) selectMainView("incidents");
    setNewIncidentAt(position);
  };
  // Ein Klick auf die Stecknadel einer Einsatzstelle öffnet den Einsatz in
  // der Ansicht „Einsätze“ (am Desktop neben der Karte).
  const openIncident = (number: number) => {
    const incident = incidents.incidents.find((i) => i.number === number);
    if (!incident) return;
    setSelectedIncidentId(incident.id);
    if (!grid) selectMainView("incidents");
  };
  // Kopplung mit dem anderen Fenster dieses Rechners (Spezifikation 17).
  const [focusRequest, setFocusRequest] = useState<LatLng | null>(null);
  const lock = useMapLock(windowRole, frameOperationId);
  const link = useWindowLink({
    role: windowRole,
    frameOperationId,
    onMessage: (message) => {
      if (message.kind === "show") {
        setFocusRequest({ lat: message.lat, lng: message.lng });
      } else if (message.kind === "open-incident") {
        openIncident(message.number);
      } else if (canCreateIncident) {
        createIncidentAt({ lat: message.lat, lng: message.lng });
      }
    },
  });
  // Kartenfenster: steht nicht allein, schließt sich mit dem Hauptfenster.
  const { alone } = useBoundToMainWindow(!mapWindow || link.peer.open);
  // Hauptfenster: fragt vor dem Schließen oder Neuladen, solange der
  // Rahmeneinsatz läuft.
  useLeaveGuard(!mapWindow && status !== "closed");
  // Hauptfenster: Steht die Karte in einem Kartenfenster (nur am Desktop),
  // zeigt es selbst keine Karte und keinen Eintrag „Lagekarte“.
  const mapElsewhere = !mapWindow && isDesktop === true && link.peer.open;
  // Dann steht das Hauptfenster (außer im Einzeleinsatz) als Raster wie in
  // EDP (Spezifikation 18): Einsatzmaske, Fahrzeuge und rechts ETB oder
  // Stärke nebeneinander, darunter die Einsätze.
  const grid = mapElsewhere && !single;
  const withStaging = (staging?.rooms.length ?? 0) > 0;
  const withAssignment = !!assignment;
  const gridTabs = useMemo<MainView[]>(
    () => [
      ...(withStaging ? GRID_TABS_WITH_STAGING : GRID_TABS),
      ...(withAssignment ? (["einteilung"] as const) : []),
    ],
    [withStaging, withAssignment],
  );
  useEffect(() => {
    // Ohne Raster gibt es keinen Reiter „Bereitstellung“.
    if (!grid && mainView === "staging") {
      selectMainView("etb");
      return;
    }
    const away = grid ? !gridTabs.includes(mainView) : mainView === "map";
    if (mapElsewhere && away) selectMainView("etb");
  }, [mapElsewhere, grid, gridTabs, mainView, selectMainView]);
  const [stripHeight, setStripHeight] = useLocalStorage({
    key: "einsatz:einsatzleiste-hoehe",
    defaultValue: INCIDENT_STRIP.initial,
  });
  const paneShown = (view: MainView) =>
    view === mainView ||
    (grid && (view === "vehicles" || view === "incidents"));
  // Kartenfenster: folgt dem Rahmeneinsatz, den das Hauptfenster zeigt.
  const followed =
    mapWindow && link.peer.open ? link.peer.frameOperationId : null;
  useEffect(() => {
    if (followed && followed !== frameOperationId) {
      router.replace(`/rahmeneinsaetze/${followed}/karte`);
    }
  }, [followed, frameOperationId, router]);
  // Kartenfenster: Stecknadel und „Einsatz hier anlegen“ gehen ans Hauptfenster.
  const withMainWindow = (act: () => void) => {
    if (link.peer.open) act();
    else showActionError(SITUATION_MAP, NO_MAIN_WINDOW);
  };
  const openIncidentFromMap = mapWindow
    ? (number: number) =>
        withMainWindow(() =>
          link.send({ kind: "open-incident", frameOperationId, number }),
        )
    : openIncident;
  const createIncidentAtFromMap = mapWindow
    ? (position: LatLng) =>
        withMainWindow(() =>
          link.send({
            kind: "create-incident-at",
            frameOperationId,
            ...position,
          }),
        )
    : createIncidentAt;
  // Ins Bild bringen: im Kartenfenster, wenn eines offen ist, sonst auf der
  // eigenen Karte. Das Schloss der jeweiligen Karte kann es verhindern.
  const showOnMap = (position: LatLng) => {
    if (mapElsewhere)
      link.send({ kind: "show", frameOperationId, ...position });
    else setFocusRequest(position);
  };
  // Hauptfenster: Wer einen Einsatz öffnet, bringt seine Einsatzstelle im
  // Kartenfenster ins Bild.
  const selectIncident = (id: string | null) => {
    setSelectedIncidentId(id);
    if (!id || !mapElsewhere) return;
    const site = mapProps.symbols.find(
      (s) => s.id === incidents.incidents.find((i) => i.id === id)?.mapSymbolId,
    );
    if (site) {
      link.send({
        kind: "show",
        frameOperationId,
        lat: site.lat,
        lng: site.lng,
      });
    }
  };

  const saveDefaultView = async (): Promise<ActionResult> => {
    const view = mapRef.current?.getView();
    if (!view) return { error: MAP_LOADING };
    return onSetDefaultView(view);
  };

  const stationsTotal = totalOf(stations.map((s) => s.reports));
  // Der in der Einsatzmaske gewählte Einsatz, solange er offen ist: oben in
  // der Fahrzeugdisposition des Rasters.
  const chosenOpen = openIncidents.find((i) => i.id === selectedIncidentId);
  const currentIncident = chosenOpen
    ? { id: chosenOpen.id, number: chosenOpen.number, title: chosenOpen.title }
    : null;
  // Die Einsätze, wie Einsatzpanel, Einsatzleiste und Einsatzmaske sie zeigen.
  const incidentProps: IncidentPanelProps = {
    ...incidents,
    offlineAuthor: currentUsername,
    vehicles: vehicles.vehicles.map((v) => ({
      ...v,
      incidentId: v.incidentId ?? null,
    })),
    siteOptions: mapProps.symbols.map((s) => ({
      id: s.id,
      label: symbolChoiceLabel(s),
    })),
    correspondents,
    readOnly: status === "closed",
    canCreate: !planned,
    showClosed: showClosedIncidents,
    onShowClosedChange: setShowClosedIncidents,
    selectedId: selectedIncidentId,
    onSelect: selectIncident,
    onLocate: locateIncidentSite,
    newIncidentAt,
    onNewIncidentAtDone: () => setNewIncidentAt(null),
    onCreate: async ({ site, ...values }) => {
      // Ohne Suche kommt eine neue Einsatzstelle wie ein neues
      // Kartenzeichen eines Fahrzeugs in die Kartenmitte; ein Treffer der
      // Suche wird unverändert übernommen.
      const chosen =
        site === "none" ? null : site === "new" ? symbolPosition() : site;
      const result = await incidents.onCreate({ ...values, site: chosen });
      // Die Karte dieses Platzes springt zur neuen Einsatzstelle (im
      // Kartenfenster, sonst die eigene); andere Plätze nicht.
      const position =
        chosen === null
          ? null
          : "mapSymbolId" in chosen
            ? (mapProps.symbols.find((s) => s.id === chosen.mapSymbolId) ??
              null)
            : chosen;
      if (!result.error && position) {
        showOnMap({ lat: position.lat, lng: position.lng });
      }
      return result;
    },
  };

  // Die Kurzhilfe erklärt, was zu sehen ist: im Kartenfenster die Karte, im
  // Raster zuerst die Aufteilung, sonst die Hauptansichten der Leiste.
  const helpTopics: HelpTopic[] = mapWindow
    ? ["map"]
    : grid
      ? ["grid", ...gridTabs, "vehicles", "incidents"]
      : (
          [
            "map",
            "etb",
            "strength",
            "vehicles",
            "incidents",
            "einteilung",
          ] satisfies MainView[]
        ).filter(
          (view) =>
            !(single && view === "incidents") &&
            !(!assignment && view === "einteilung") &&
            !(mapElsewhere && view === "map"),
        );
  const help = (
    <ShortHelp
      topics={helpTopics}
      current={mapWindow ? "map" : grid ? "grid" : mainView}
    />
  );

  const mainViewBar = mapWindow ? null : (
    <MainViewBar
      activeView={mainView}
      onSelect={selectMainView}
      newEtbEntries={newEtbEntries}
      withoutIncidents={single}
      withoutMap={mapElsewhere}
      withAssignment={!!assignment}
    />
  );

  return (
    <LageansichtShell
      frameOperationName={frameOperationName}
      frameOperationNumber={frameOperationNumber}
      exercise={exercise}
      status={status}
      plannedStart={plannedStart}
      notConducted={notConducted}
      archiveUrl={archiveUrl}
      archiveOutdated={archiveOutdated}
      archiveMail={archiveMail}
      interimPdfUrl={interimPdfUrl}
      patientsUrl={patientsUrl}
      onOpenMapWindow={mapWindow ? null : () => openMapWindow(frameOperationId)}
      onOpenDashboardWindow={
        mapWindow ? null : () => openDashboardWindow(frameOperationId)
      }
      onOpenService={onOpenService}
      startConflicts={startConflicts}
      onChangePlannedStart={onChangePlannedStart}
      single={single}
      onExpand={onExpand}
      viewLinks={viewLinks}
      onCreateViewLink={onCreateViewLink}
      onRevokeViewLink={onRevokeViewLink}
      frameOperationLog={frameOperationLog}
      canShare={canShare}
      registration={registration}
      onSetDefaultView={saveDefaultView}
      setDefaultViewDisabled={!mapShown}
      navigation={grid ? null : mainViewBar}
      connected={connected}
      connecting={connecting}
      loadedAt={loadedAt ? new Date(loadedAt) : undefined}
      help={help}
    >
      <Box
        className="situation-workspace"
        data-incident-detail={wideSidebar ? "" : undefined}
        data-layout={isDesktop === null ? "unknown" : undefined}
        data-window={mapWindow ? "map" : undefined}
        data-map-elsewhere={mapElsewhere ? "" : undefined}
        data-grid={grid ? "" : undefined}
        style={
          grid
            ? ({
                "--incident-strip-height": `${stripHeight}px`,
              } as CSSProperties)
            : undefined
        }
      >
        {!mapElsewhere && (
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
            onOpenIncident={single ? undefined : openIncidentFromMap}
            onCreateIncidentAt={
              canCreateIncident ? createIncidentAtFromMap : undefined
            }
            focusRequest={focusRequest}
            locked={lock.locked}
            onToggleLock={lock.toggle}
          />
        )}

        {!mapWindow && (
          <>
            <Box
              className="etb-pane"
              data-view="etb"
              style={{
                flex: 1,
                minHeight: 0,
                display: paneShown("etb") ? undefined : "none",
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
                readOnly={planned || status === "closed"}
                frameOperationId={frameOperationId}
                target={journalTarget}
                entries={journalEntries}
                correspondents={correspondents}
                onAdd={onAddJournalEntry}
                offlineAuthor={currentUsername}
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
                display: paneShown("strength") ? undefined : "none",
              }}
              py="sm"
            >
              {planned && (
                <Alert color="orange" mb="sm">
                  Der Dienst ist in Vorbereitung. Stellen lassen sich schon
                  anlegen; Stärkemeldungen beginnen mit „Dienst eröffnen“.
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
                // Frei: weder Einsatzstelle noch Kartenzeichen eines Fahrzeugs.
                symbols={mapProps.symbols
                  .filter((s) => !s.incident && !s.vehicle)
                  .map((s) => ({ id: s.id, label: symbolChoiceLabel(s) }))}
                onLinkStationSymbol={
                  status === "closed" ? undefined : onLinkStationSymbol
                }
              />
            </Box>

            {assignment && (
              <Box
                className="assignment-pane"
                data-view="einteilung"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflow: "auto",
                  display: mainView === "einteilung" ? undefined : "none",
                }}
                py="sm"
              >
                <AssignmentPanel {...assignment} />
              </Box>
            )}

            {grid && staging && (
              <Box
                className="staging-pane"
                data-view="staging"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflow: "auto",
                  display: mainView === "staging" ? undefined : "none",
                }}
                py="sm"
              >
                <StagingPanel
                  {...staging}
                  readOnly={status === "closed"}
                  incidents={openIncidents.map((i) => ({
                    id: i.id,
                    number: i.number,
                    title: i.title,
                  }))}
                />
              </Box>
            )}

            <Box
              className="vehicles-pane"
              data-view="vehicles"
              style={{
                flex: 1,
                minHeight: 0,
                overflow: "auto",
                display: paneShown("vehicles") ? undefined : "none",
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
                stationsTotal={stationsTotal}
                onCreateSymbol={(id) => {
                  const { lat, lng } = symbolPosition();
                  return vehicles.onCreateSymbol(id, lat, lng);
                }}
                incidents={(single ? [] : openIncidents).map((i) => ({
                  id: i.id,
                  number: i.number,
                  title: i.title,
                  sectionName:
                    incidents.sections.find((s) => s.id === i.sectionId)
                      ?.name ?? null,
                }))}
                onAssignIncident={incidents.onAssign}
                onReturnToPool={incidents.onReturnToPool}
                dispatch={grid ? { incident: currentIncident } : undefined}
              />
            </Box>

            <Box
              className="incidents-pane"
              data-view="incidents"
              style={{
                flex: 1,
                minHeight: 0,
                overflow: "auto",
                display: paneShown("incidents") ? undefined : "none",
              }}
              py="sm"
            >
              {grid ? (
                <IncidentList {...incidentProps} columns acceptsVehicles />
              ) : (
                <IncidentPanel {...incidentProps} />
              )}
            </Box>

            {grid ? (
              <>
                <Box className="mask-pane" data-view="mask" py="sm">
                  <IncidentMask
                    {...incidentProps}
                    frameOperationName={frameOperationName}
                    status={status}
                    total={stationsTotal}
                  />
                </Box>
                <RowSplitter
                  label="Höhe der Einsatzleiste"
                  height={stripHeight}
                  min={INCIDENT_STRIP.min}
                  max={INCIDENT_STRIP.max}
                  onChange={setStripHeight}
                />
                <Box className="grid-tabs">
                  <MainViewBar
                    activeView={mainView}
                    onSelect={selectMainView}
                    newEtbEntries={newEtbEntries}
                    views={gridTabs}
                  />
                </Box>
              </>
            ) : (
              <Box className="sidebar-bar">{mainViewBar}</Box>
            )}
          </>
        )}
        {mapWindow && alone && <MainWindowMissing />}
      </Box>
    </LageansichtShell>
  );
}
