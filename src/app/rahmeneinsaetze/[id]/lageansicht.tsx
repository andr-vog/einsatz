import { notFound } from "next/navigation";
import type {
  AssignmentPanelProps,
  DevicesView,
} from "@/helfer/AssignmentPanel";
import { assignmentLine } from "@/helfer/assignment-functions";
import type { RegistrationPanelProps } from "@/helfer/RegistrationPanel";
import {
  entryNumberLabel,
  type JournalNumbering,
} from "@/journal/entry-number";
import type { JournalEntryView } from "@/journal/JournalEntry";
import { mergeJournals } from "@/journal/merged-journal";
import type { RenderedArea } from "@/map/SituationMap";
import type {
  WorkspaceImageOverlay,
  WorkspaceKmlOverlay,
  WorkspaceSymbol,
} from "@/map/SituationMapView";
import { SituationWorkspace } from "@/map/SituationWorkspace";
import { mapTileUrl } from "@/map/tiles";
import type { WindowRole } from "@/map/window-link";
import { archiveMailPreset } from "@/server/archive/archive-mail";
import { getArchiveInfo } from "@/server/archive/archives";
import { listAreas } from "@/server/areas/areas";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import {
  listAssignableUsers,
  listMembers,
} from "@/server/auth/frame-operation-members";
import { hasRight, mayInFrameOperation } from "@/server/auth/permissions";
import { actorName } from "@/server/auth/users";
import type { Queryable } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import {
  type DeviceView,
  devicesFor,
} from "@/server/devices/device-allocations";
import { listLogEntries } from "@/server/frame-operation-log/frame-operation-log";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { GEOCODER_ATTRIBUTION } from "@/server/geocoder/photon";
import {
  type AssignedPerson,
  type AssignmentBoard,
  assignableAbsent,
  assignmentBoard,
  type Person,
} from "@/server/helfer/assignments";
import {
  attendanceOf,
  currentRegistrationCode,
} from "@/server/helfer/registration";
import { listImageOverlays } from "@/server/image-overlays/image-overlays";
import { overlayCacheToken } from "@/server/image-overlays/image-storage";
import {
  listIncidents,
  listSymbolIncidents,
} from "@/server/incidents/incidents";
import { listCorrespondents } from "@/server/journal/correspondents";
import {
  type JournalEntry,
  listEntries,
  listIncidentEntriesOf,
} from "@/server/journal/journal";
import { listKmlOverlays } from "@/server/kml/kml-overlays";
import { mailAvailable } from "@/server/mail/smtp-config";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import { listLagePatients } from "@/server/patient-records/records";
import { listSections } from "@/server/sections/sections";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { listRoomDevices } from "@/server/staging/room-devices";
import {
  arrivalChoices,
  listStagingStays,
  stayView,
} from "@/server/staging/staging-stays";
import { listStations } from "@/server/strength/stations";
import { listStrengthReports } from "@/server/strength/strength-reports";
import { traccar } from "@/server/traccar/traccar";
import { loadUhsOccupancy } from "@/server/uhs/uhs-situation";
import {
  listDeployableVehicles,
  listFrameOperationVehicles,
  listSymbolVehicles,
} from "@/server/vehicles/frame-operation-vehicles";
import { listViewLinks } from "@/server/viewlinks/view-links";
import { what3wordsClient } from "@/server/what3words/what3words-service";
import type { StationView } from "@/strength/StrengthPanel";
import { type UhsOccupancyView, uhsSummary } from "@/uhs/uhs-section";
import {
  expandToFrameOperationAction,
  openPreparedFrameOperationAction,
  sendArchiveMailAction,
  setPlannedStartAction,
} from "../lifecycle-actions";
import { setDefaultViewAction } from "./actions";
import {
  createAreaAction,
  deleteAreaAction,
  updateAreaGeometryAction,
  updateAreaStyleAction,
} from "./area-actions";
import {
  addPresentAction,
  allocateDeviceAction,
  assignAction,
  endAssignmentAction,
  endDeviceAllocationAction,
} from "./assignment-actions";
import { geocodeAddressAction } from "./geocode-actions";
import {
  deleteImageOverlayAction,
  setImageOverlayVisibilityAction,
  updateImageOverlayPlacementAction,
} from "./image-overlay-actions";
import {
  addIncidentEntryAction,
  closeIncidentAction,
  createIncidentAction,
  reopenIncidentAction,
  updateIncidentAction,
} from "./incident-actions";
import {
  addJournalEntryAction,
  annulEntryAction,
  correctEntryAction,
} from "./journal-actions";
import {
  addKmlUrlAction,
  reloadKmlAction,
  removeKmlAction,
  setKmlVisibilityAction,
} from "./kml-actions";
import {
  nearestAddressAction,
  what3wordsAtAction,
  what3wordsPositionAction,
} from "./location-actions";
import {
  deleteMapSymbolAction,
  moveMapSymbolAction,
  placeMapSymbolAction,
  updateMapSymbolCompositionAction,
} from "./map-symbol-actions";
import { assignMemberAction, unassignMemberAction } from "./member-actions";
import {
  createRegistrationCodeAction,
  resolveRegistrationAction,
  revokeRegistrationCodeAction,
} from "./registration-actions";
import {
  createRoomCodeAction,
  signOutRoomDevicesAction,
} from "./room-device-actions";
import { createSectionAction, renameSectionAction } from "./section-actions";
import { acceptVehicleAction, departVehicleAction } from "./staging-actions";
import {
  annulStrengthReportAction,
  correctStrengthReportAction,
  createStationAction,
  linkStationSymbolAction,
  recordStrengthReportAction,
  renameStationAction,
  reportTotalStrengthAction,
} from "./strength-actions";
import {
  assignTraccarDeviceAction,
  listTraccarDevicesAction,
  unassignTraccarDeviceAction,
} from "./traccar-actions";
import {
  acknowledgeSpeechRequestAction,
  addVehicleToSingleIncidentAction,
  assignVehicleAction,
  createVehicleSymbolAction,
  crewFromAssignmentsAction,
  deployForeignVehicleAction,
  deployVehicleAction,
  linkVehicleSymbolAction,
  releaseVehicleAction,
  removeVehicleFromSingleIncidentAction,
  requestSpeechAction,
  returnVehicleToPoolAction,
  setVehicleCrewAction,
  setVehicleStatusAction,
} from "./vehicle-actions";
import {
  createViewLinkAction,
  revokeViewLinkAction,
} from "./view-link-actions";

const toView = (
  entry: JournalEntry,
  numbering: JournalNumbering,
): JournalEntryView => ({
  id: entry.id,
  number: entry.number,
  numberLabel: entryNumberLabel(entry, numbering),
  createdAt: entry.createdAt.toISOString(),
  recordedAt: entry.recordedAt ? entry.recordedAt.toISOString() : null,
  text: entry.text,
  type: entry.type,
  state: entry.state,
  author: entry.author,
  editedAt: entry.editedAt ? entry.editedAt.toISOString() : null,
  annulledAt: entry.annulledAt ? entry.annulledAt.toISOString() : null,
  annulledBy: entry.annulledBy,
  sender: entry.sender,
  recipient: entry.recipient,
  channel: entry.channel,
  revisions: entry.revisions.map((r) => ({
    text: r.text,
    author: r.author,
    createdAt: r.createdAt.toISOString(),
    sender: r.sender,
    recipient: r.recipient,
    channel: r.channel,
  })),
});

/**
 * Lädt und zeigt einen Rahmeneinsatz: als Lageansicht (Hauptfenster) oder als
 * Kartenfenster (nur die Lagekarte, Spezifikation 17). Dieselben Rechte und
 * Daten; das Kartenfenster nutzt nur, was die Karte braucht.
 */
export async function renderLageansicht(id: string, windowRole: WindowRole) {
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  const db = getDb();
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation) notFound();
  // Traccar, Zuweisung und das technische Protokoll nur für Admin und
  // Führung; Mitarbeit bekommt deren Daten gar nicht erst, auch keine
  // Traccar-Gerätenummern an den Kartenzeichen.
  const canLead = hasRight(user.role, "einsätze-führen");
  // Einteilen, Registrierungs-QR und Ansichtslinks auch für die
  // Einsatzleitung aus der Einteilung (Spez. 24).
  const canDirect = await mayInFrameOperation(
    db,
    user,
    "einsatz-leiten",
    frameOperation.id,
  );

  const entries = (await listEntries(db, frameOperation.id)).map((e) =>
    toView(e, frameOperation),
  );
  const correspondents = await listCorrespondents(db, frameOperation.id);
  const symbolVehicles = await listSymbolVehicles(db, frameOperation.id);
  const symbolIncidents = await listSymbolIncidents(db, frameOperation.id);
  // Am Kartenzeichen eines Bereitstellungsraums die Fahrzeuge im Raum.
  // Wer wo eingeteilt ist, sehen alle an Fahrzeug, UHS und Bereitstellungsraum.
  const board = await assignmentBoard(db, frameOperation.id);
  const allStations = await listStations(db, frameOperation.id);
  const linkedRooms = allStations.filter(
    (s) => s.kind === "bereitstellungsraum" && s.mapSymbolId,
  );
  const openStays =
    linkedRooms.length > 0
      ? (await listStagingStays(db, frameOperation.id)).filter(
          (s) => !s.departedAt,
        )
      : [];
  const symbolRooms = new Map(
    linkedRooms.map((room) => [
      room.mapSymbolId as string,
      {
        name: room.name,
        vehicles: openStays.filter((s) => s.stationId === room.id).length,
      },
    ]),
  );
  // An einer UHS die Belegung in Zahlen (Spezifikation 22), solange sie läuft.
  const uhsOccupancy = await loadUhsOccupancy(
    db,
    patientRecordsEnabled() && frameOperation.status === "active"
      ? getPatientDb()
      : null,
    frameOperation.id,
  );
  const symbolUhs = new Map(
    allStations
      .filter((s) => s.mapSymbolId && uhsOccupancy.has(s.id))
      .map((s) => [
        s.mapSymbolId as string,
        {
          name: s.name,
          detail: uhsSummary(uhsOccupancy.get(s.id) as UhsOccupancyView),
        },
      ]),
  );
  const symbols: WorkspaceSymbol[] = (
    await listMapSymbols(db, frameOperation.id)
  ).map((s) => ({
    id: s.id,
    lat: s.lat,
    lng: s.lng,
    composition: s.composition,
    positionSource: s.positionSource,
    reportedAt: s.reportedAt,
    traccarDeviceId: canLead ? s.traccarDeviceId : null,
    vehicle: symbolVehicles.get(s.id) ?? null,
    incident: symbolIncidents.get(s.id) ?? null,
    stagingRoom: symbolRooms.get(s.id) ?? null,
    uhs: symbolUhs.get(s.id) ?? null,
  }));
  const areas: RenderedArea[] = (await listAreas(db, frameOperation.id)).map(
    (a) => ({
      id: a.id,
      geometry: a.geometry,
      color: a.color,
      opacity: a.opacity,
      label: a.label,
    }),
  );
  const kmlOverlays: WorkspaceKmlOverlay[] = (
    await listKmlOverlays(db, frameOperation.id)
  ).map((o) => ({
    id: o.id,
    name: o.name,
    sourceType: o.sourceType,
    visible: o.visible,
    content: o.content,
  }));
  const imageOverlays: WorkspaceImageOverlay[] = (
    await listImageOverlays(db, frameOperation.id)
  ).map((o) => ({
    id: o.id,
    name: o.name,
    imageUrl: `/rahmeneinsaetze/${frameOperation.id}/overlays/${o.id}?v=${overlayCacheToken(o.filePath)}`,
    placement: o.placement,
    aspect: o.widthPx / o.heightPx,
    visible: o.visible,
  }));
  const viewLinks = canDirect
    ? (await listViewLinks(db, frameOperation.id)).map((l) => ({
        id: l.id,
        label: l.label,
        createdBy: l.createdBy,
        expiresAt: l.expiresAt.toISOString(),
        revokedAt: l.revokedAt ? l.revokedAt.toISOString() : null,
        revokedBy: l.revokedBy,
      }))
    : [];
  const members = canLead
    ? {
        members: await listMembers(db, frameOperation.id),
        assignable: await listAssignableUsers(db),
        onAssign: assignMemberAction.bind(null, frameOperation.id),
        onUnassign: unassignMemberAction.bind(null, frameOperation.id),
        readOnly: frameOperation.status === "closed",
      }
    : null;
  const registration = canDirect
    ? await registrationView(db, frameOperation.id, {
        readOnly: frameOperation.status === "closed",
      })
    : null;
  const assignment = canDirect
    ? await assignmentView(db, frameOperation.id, board, {
        readOnly: frameOperation.status === "closed",
      })
    : null;
  const frameOperationLog = canLead
    ? (await listLogEntries(db, frameOperation.id)).map((e) => ({
        id: e.id,
        occurredAt: e.occurredAt.toISOString(),
        actor: e.actor,
        text: e.text,
      }))
    : null;
  const reports = await listStrengthReports(db, frameOperation.id);
  const stations: StationView[] = allStations.map((s) => ({
    id: s.id,
    name: s.name,
    people: board.stations
      .find((b) => b.id === s.id)
      ?.people.map((p) => assignmentLine(p)),
    kind: s.kind,
    mapSymbolId: s.mapSymbolId,
    roomHref:
      s.kind === "bereitstellungsraum"
        ? `/rahmeneinsaetze/${frameOperation.id}/bereitstellung/${s.id}`
        : undefined,
    uhs: uhsOccupancy.get(s.id),
    boardHref: uhsOccupancy.has(s.id)
      ? `/rahmeneinsaetze/${frameOperation.id}/patienten`
      : undefined,
    reports: reports
      .filter((r) => r.stationId === s.id)
      .map((r) => ({
        id: r.id,
        leaders: r.leaders,
        subLeaders: r.subLeaders,
        crew: r.crew,
        additionalPersonnel: r.additionalPersonnel,
        note: r.note,
        reportedAt: r.reportedAt.toISOString(),
        state: r.state,
        number: r.number,
      })),
  }));
  // Bereitstellungsräume (Spezifikation 19): Reiter im Raster und „im BR
  // Nord“ an den Fahrzeugen.
  const rooms = allStations
    .filter((s) => s.kind === "bereitstellungsraum")
    .map((s) => ({ id: s.id, name: s.name }));
  const stays =
    rooms.length > 0 ? await listStagingStays(db, frameOperation.id) : [];
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const roomOfVehicle = new Map(
    stays
      .filter((s) => !s.departedAt)
      .map((s) => [s.vehicleId, roomName.get(s.stationId) ?? null]),
  );
  const vehicleBoard = new Map(board.vehicles.map((v) => [v.id, v]));
  const vehicles = (
    await listFrameOperationVehicles(db, frameOperation.id)
  ).map((v) => ({
    id: v.id,
    callSign: v.callSign,
    vehicleType: v.vehicleType,
    organizationalUnitName: v.organizationalUnitName,
    crew: v.crew,
    status: v.status,
    statusChangedAt: v.statusChangedAt.toISOString(),
    speechRequest: v.speechRequest,
    mapSymbolId: v.mapSymbolId,
    incidentId: v.incidentId,
    stagingRoomName: roomOfVehicle.get(v.id) ?? null,
    foreign: v.vehicleId === null,
    people: vehicleBoard
      .get(v.id)
      ?.people.map((p) =>
        assignmentLine(p, { trupp: vehicleBoard.get(v.id)?.trupp }),
      ),
    crewByHand: vehicleBoard.get(v.id)?.crewByHand,
  }));
  const incidentEntries = await listIncidentEntriesOf(db, frameOperation.id);
  const incidents = (await listIncidents(db, frameOperation.id)).map((i) => ({
    id: i.id,
    number: i.number,
    title: i.title,
    keyword: i.keyword,
    address: i.address,
    mapSymbolId: i.mapSymbolId,
    sectionId: i.sectionId,
    reporter: i.reporter,
    reportedAt: i.reportedAt.toISOString(),
    openedAt: i.openedAt.toISOString(),
    closedAt: i.closedAt ? i.closedAt.toISOString() : null,
    closed: i.status === "closed",
    entries: incidentEntries
      .filter((e) => e.incidentId === i.id)
      .map((e) => toView(e, frameOperation)),
  }));
  // Einsetzen nur Admin und Führung, und nur in einem offenen Rahmeneinsatz
  // (aktiv oder in Vorbereitung).
  const deployable =
    canLead && frameOperation.status !== "closed"
      ? await listDeployableVehicles(db, frameOperation.id)
      : null;
  // Fremdfahrzeuge (ohne Stammdaten) setzt ein, wer auch sonst einsetzt;
  // Fahrzeugarten und Gliederungen sind nur Vorschläge.
  const foreign = deployable
    ? await (async () => {
        const choices = await arrivalChoices(db);
        return {
          vehicleTypes: choices.vehicleTypes,
          organizationalUnitNames: choices.organizationalUnitNames,
          onDeploy: deployForeignVehicleAction.bind(null, frameOperation.id),
        };
      })()
    : null;
  const archive =
    frameOperation.status === "closed"
      ? await getArchiveInfo(db, frameOperation.id)
      : null;
  // Offene Patientenprotokolle, nur Nummer, Einsatz und wer führt (wie im
  // ETB): „P 12“ am Einsatz, Patienten ohne Einsatz unter den Einsätzen.
  const patients =
    patientRecordsEnabled() && frameOperation.status === "active"
      ? (await listLagePatients(getPatientDb(), frameOperation.id)).map(
          (p) => ({ ...p, createdAt: p.createdAt.toISOString() }),
        )
      : [];
  const tileUrl = mapTileUrl();
  // Ein Einzeleinsatz zeigt Rahmen-ETB und ETB seines einzigen Einsatzes als
  // eines; neue Einträge gehen in das des Einsatzes, Fahrzeuge in den Einsatz.
  const single = frameOperation.kind === "single" ? incidents[0] : null;

  return (
    <SituationWorkspace
      windowRole={windowRole}
      frameOperationId={frameOperation.id}
      frameOperationName={frameOperation.name}
      frameOperationNumber={frameOperation.number}
      exercise={frameOperation.exercise}
      status={frameOperation.status}
      plannedStart={frameOperation.plannedStart?.toISOString() ?? null}
      notConducted={frameOperation.notConducted}
      archiveUrl={
        archive ? `/rahmeneinsaetze/${frameOperation.id}/archiv` : null
      }
      archiveMail={
        archive && canLead && mailAvailable()
          ? {
              preset: await archiveMailPreset(db),
              onSend: sendArchiveMailAction.bind(null, frameOperation.id),
            }
          : null
      }
      interimPdfUrl={
        frameOperation.status === "active"
          ? `/rahmeneinsaetze/${frameOperation.id}/zwischenstand`
          : null
      }
      patientsUrl={
        patientRecordsEnabled() && frameOperation.status !== "planned"
          ? `/rahmeneinsaetze/${frameOperation.id}/patienten`
          : null
      }
      onOpenService={
        canLead && frameOperation.status === "planned"
          ? openPreparedFrameOperationAction.bind(null, frameOperation.id)
          : null
      }
      single={single !== null}
      onExpand={
        canLead && single && frameOperation.status === "active"
          ? expandToFrameOperationAction.bind(null, frameOperation.id)
          : null
      }
      onChangePlannedStart={
        canLead && frameOperation.status === "planned"
          ? setPlannedStartAction.bind(null, frameOperation.id)
          : null
      }
      currentUsername={actorName(user)}
      staging={
        rooms.length > 0
          ? {
              rooms,
              stays: stays.map(stayView),
              ...(await arrivalChoices(db)),
              onAccept: acceptVehicleAction.bind(null, frameOperation.id),
              onDepart: departVehicleAction,
            }
          : undefined
      }
      viewLinks={viewLinks}
      // Ansichtslinks eines abgeschlossenen funktionieren nicht mehr.
      canShare={canDirect && frameOperation.status !== "closed"}
      members={members}
      registration={registration}
      assignment={assignment}
      onCreateViewLink={createViewLinkAction.bind(null, frameOperation.id)}
      onRevokeViewLink={revokeViewLinkAction.bind(null, frameOperation.id)}
      frameOperationLog={frameOperationLog}
      traccar={
        canLead && traccar()
          ? {
              onListDevices: listTraccarDevicesAction,
              onAssign: assignTraccarDeviceAction.bind(null, frameOperation.id),
              onUnassign: unassignTraccarDeviceAction.bind(
                null,
                frameOperation.id,
              ),
            }
          : null
      }
      frameOperationDefaultView={frameOperation.defaultView}
      organizationDefaultView={await readOrganizationDefaultView(db)}
      tileUrl={tileUrl}
      symbols={symbols}
      journalEntries={single ? mergeJournals(entries, single.entries) : entries}
      correspondents={correspondents}
      onAddJournalEntry={
        single
          ? addIncidentEntryAction.bind(null, single.id)
          : addJournalEntryAction.bind(null, frameOperation.id)
      }
      onCorrectJournalEntry={correctEntryAction}
      onAnnulJournalEntry={annulEntryAction}
      onSetDefaultView={setDefaultViewAction.bind(null, frameOperation.id)}
      onPlace={placeMapSymbolAction.bind(null, frameOperation.id)}
      onMove={moveMapSymbolAction.bind(null, frameOperation.id)}
      onUpdate={updateMapSymbolCompositionAction.bind(null, frameOperation.id)}
      onDelete={deleteMapSymbolAction.bind(null, frameOperation.id)}
      onGeocode={geocodeAddressAction.bind(null, frameOperation.id)}
      geocoderAttribution={GEOCODER_ATTRIBUTION}
      locationServices={{
        what3words: what3wordsClient()
          ? {
              wordsAt: what3wordsAtAction.bind(null, frameOperation.id),
              positionOf: what3wordsPositionAction.bind(
                null,
                frameOperation.id,
              ),
            }
          : null,
        nearestAddress: nearestAddressAction.bind(null, frameOperation.id),
      }}
      areas={areas}
      onCreateArea={createAreaAction.bind(null, frameOperation.id)}
      onUpdateAreaStyle={updateAreaStyleAction.bind(null, frameOperation.id)}
      onUpdateAreaGeometry={updateAreaGeometryAction.bind(
        null,
        frameOperation.id,
      )}
      onDeleteArea={deleteAreaAction.bind(null, frameOperation.id)}
      kmlOverlays={kmlOverlays}
      onAddKmlUrl={addKmlUrlAction.bind(null, frameOperation.id)}
      onSetKmlVisibility={setKmlVisibilityAction.bind(null, frameOperation.id)}
      onReloadKml={reloadKmlAction.bind(null, frameOperation.id)}
      onRemoveKml={removeKmlAction.bind(null, frameOperation.id)}
      imageOverlays={imageOverlays}
      onUpdateImagePlacement={updateImageOverlayPlacementAction.bind(
        null,
        frameOperation.id,
      )}
      onSetImageVisibility={setImageOverlayVisibilityAction.bind(
        null,
        frameOperation.id,
      )}
      onDeleteImage={deleteImageOverlayAction.bind(null, frameOperation.id)}
      stations={stations}
      onCreateStation={createStationAction.bind(null, frameOperation.id)}
      onRenameStation={renameStationAction}
      onLinkStationSymbol={linkStationSymbolAction}
      {...(canLead && frameOperation.status !== "closed"
        ? {
            roomDevices: (await listRoomDevices(db, frameOperation.id)).map(
              (d) => ({
                stationId: d.stationId,
                number: d.number,
                signedInAt: d.signedInAt.toISOString(),
                lastUsedAt: d.lastUsedAt.toISOString(),
              }),
            ),
            onCreateRoomCode: createRoomCodeAction,
            onSignOutRoomDevices: signOutRoomDevicesAction,
          }
        : {})}
      onRecordStrengthReport={recordStrengthReportAction}
      onReportTotalStrength={reportTotalStrengthAction.bind(
        null,
        frameOperation.id,
      )}
      onCorrectStrengthReport={correctStrengthReportAction}
      onAnnulStrengthReport={annulStrengthReportAction}
      vehicles={{
        vehicles,
        deployable,
        foreign,
        canLead,
        onDeploy: (single
          ? addVehicleToSingleIncidentAction
          : deployVehicleAction
        ).bind(null, frameOperation.id),
        onRelease: single
          ? removeVehicleFromSingleIncidentAction
          : releaseVehicleAction,
        onSetStatus: setVehicleStatusAction,
        onRequestSpeech: requestSpeechAction,
        onAcknowledgeSpeech: acknowledgeSpeechRequestAction,
        onSetCrew: setVehicleCrewAction,
        onLinkSymbol: linkVehicleSymbolAction,
        onCreateSymbol: createVehicleSymbolAction,
      }}
      incidents={{
        incidents,
        patients,
        patientsUrl:
          patients.length > 0
            ? `/rahmeneinsaetze/${frameOperation.id}/patienten`
            : null,
        sections: (await listSections(db, frameOperation.id)).map((s) => ({
          id: s.id,
          name: s.name,
        })),
        canLead,
        onCreateSection: createSectionAction.bind(null, frameOperation.id),
        onRenameSection: renameSectionAction,
        onCreate: createIncidentAction.bind(null, frameOperation.id),
        onUpdate: updateIncidentAction,
        onClose: closeIncidentAction,
        uhs: allStations
          .filter((s) => s.kind === "uhs")
          .map((s) => ({ id: s.id, name: s.name })),
        onReopen: reopenIncidentAction,
        onAssign: assignVehicleAction,
        onReturnToPool: returnVehicleToPoolAction,
        onSetStatus: setVehicleStatusAction,
        onRequestSpeech: requestSpeechAction,
        onAddEntry: addIncidentEntryAction,
        onCorrectEntry: correctEntryAction,
        onAnnulEntry: annulEntryAction,
      }}
    />
  );
}

/** Registrierungs-QR und Anwesenheit für den Dialog „Helfer-Registrierung“. */
async function registrationView(
  db: Queryable,
  frameOperationId: string,
  { readOnly }: { readOnly: boolean },
): Promise<RegistrationPanelProps> {
  const { pending, present } = await attendanceOf(db, frameOperationId);
  return {
    code: (await currentRegistrationCode(db, frameOperationId))?.code ?? null,
    pending: pending.map((p) => ({ ...p, at: p.at.toISOString() })),
    present: present.map((p) => ({ ...p, since: p.since.toISOString() })),
    onCreate: createRegistrationCodeAction.bind(null, frameOperationId),
    onRevoke: revokeRegistrationCodeAction.bind(null, frameOperationId),
    onResolve: resolveRegistrationAction.bind(null, frameOperationId),
    readOnly,
  };
}

/** Die Einteilungstafel für den Reiter „Einteilung“. */
async function assignmentView(
  db: Queryable,
  frameOperationId: string,
  board: AssignmentBoard,
  { readOnly }: { readOnly: boolean },
): Promise<AssignmentPanelProps> {
  const person = (p: Person) => ({
    userId: p.userId,
    displayName: p.displayName,
    hasAccess: p.hasAccess,
  });
  const assigned = (p: AssignedPerson) => ({
    ...person(p),
    function: p.function,
    strength: p.strength,
  });
  return {
    board: {
      present: board.present.map(person),
      fuehrung: board.fuehrung.map(assigned),
      vehicles: board.vehicles.map((v) => ({
        ...v,
        people: v.people.map(assigned),
      })),
      stations: board.stations.map((s) => ({
        ...s,
        people: s.people.map(assigned),
      })),
    },
    absent: readOnly
      ? []
      : (await assignableAbsent(db, frameOperationId)).map(person),
    onAssign: assignAction.bind(null, frameOperationId),
    onEnd: endAssignmentAction.bind(null, frameOperationId),
    onAddPresent: addPresentAction.bind(null, frameOperationId),
    onCrewFromAssignments: crewFromAssignmentsAction,
    readOnly,
    devices: await devicesView(db, frameOperationId),
  };
}

/** Die Geräte für die Einteilungstafel; ohne Funktionskonten keine. */
async function devicesView(
  db: Queryable,
  frameOperationId: string,
): Promise<DevicesView | undefined> {
  const { allocated, available } = await devicesFor(db, frameOperationId);
  if (allocated.length === 0 && available.length === 0) return undefined;
  const item = (d: DeviceView) => ({
    userId: d.userId,
    name: d.name,
    kind: d.kind === "uhs" ? ("uhs" as const) : ("anzeige" as const),
    elsewhere: d.elsewhere,
    stationName: d.stationName,
  });
  return {
    allocated: allocated.map(item),
    available: available.map(item),
    onAllocate: allocateDeviceAction.bind(null, frameOperationId),
    onEnd: endDeviceAllocationAction.bind(null, frameOperationId),
  };
}
