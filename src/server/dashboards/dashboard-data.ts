import type { DashboardData, DashboardMap } from "@/dashboard/data";
import { withClosedIncidents } from "@/incidents/incident";
import { entryNumberLabel } from "@/journal/entry-number";
import { mapTileUrl } from "@/map/tiles";
import { listAreas } from "@/server/areas/areas";
import type { Db } from "@/server/db/db";
import type { FrameOperation } from "@/server/frame-operations/frame-operations";
import { listImageOverlays } from "@/server/image-overlays/image-overlays";
import { overlayCacheToken } from "@/server/image-overlays/image-storage";
import {
  listIncidents,
  listSymbolIncidents,
} from "@/server/incidents/incidents";
import {
  type JournalEntry,
  listEntries,
  listIncidentEntriesOf,
} from "@/server/journal/journal";
import { listKmlOverlays } from "@/server/kml/kml-overlays";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import { getNote } from "@/server/notes/frame-operation-notes";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import {
  countRecords,
  listLagePatients,
} from "@/server/patient-records/records";
import { listSections } from "@/server/sections/sections";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import {
  listStagingStays,
  type StagingStay,
} from "@/server/staging/staging-stays";
import { listStations, type Station } from "@/server/strength/stations";
import { listStrengthReports } from "@/server/strength/strength-reports";
import { byStation } from "@/server/strength/total-strength";
import { loadUhsOccupancy } from "@/server/uhs/uhs-situation";
import {
  listFrameOperationVehicles,
  listSymbolVehicles,
} from "@/server/vehicles/frame-operation-vehicles";
import { latestValidReport } from "@/strength/strength";
import { totalOf } from "@/strength/total";
import {
  type UhsOccupancyView,
  type UhsStationOccupancy,
  uhsSummary,
} from "@/uhs/uhs-section";

/** So viele ETB-Einträge holt das Dashboard höchstens; ein Baustein zeigt bis zu 100. */
export const JOURNAL_LIMIT = 100;

/**
 * Lädt, was die Bausteine eines Dashboards zeigen (Spezifikation 23): ein
 * Abruf für alle Bausteine. Der Aufrufer hat das Recht am Rahmeneinsatz schon
 * geprüft. Patienten nur als Zahlen, wie in der Mobilansicht; Zählen ist
 * kein Lesezugriff.
 */
export async function loadDashboardData(
  db: Db,
  frameOperation: FrameOperation,
  options: { patientDb?: () => Db | null } = {},
): Promise<DashboardData> {
  const id = frameOperation.id;
  const vehicles = await listFrameOperationVehicles(db, id);
  const incidents = await listIncidents(db, id);
  const incidentNumber = new Map(incidents.map((i) => [i.id, i.number]));
  const sectionName = new Map(
    (await listSections(db, id)).map((s) => [s.id, s.name]),
  );
  const stations = await listStations(db, id);
  const roomName = new Map(
    stations
      .filter((s) => s.kind === "bereitstellungsraum")
      .map((s) => [s.id, s.name]),
  );
  const openStays =
    roomName.size > 0
      ? (await listStagingStays(db, id))
          .filter((s) => !s.departedAt)
          .sort((a, b) => a.arrivedAt.getTime() - b.arrivedAt.getTime())
      : [];
  const roomOfVehicle = new Map(
    openStays.map((s) => [s.vehicleId, roomName.get(s.stationId) ?? null]),
  );
  const reports = await listStrengthReports(db, id);
  const total = totalOf(byStation(reports));

  const pdb =
    options.patientDb?.() ?? (patientRecordsEnabled() ? getPatientDb() : null);
  const lagePatients =
    pdb && frameOperation.status === "active"
      ? await listLagePatients(pdb, id)
      : null;
  const counts = pdb && lagePatients ? await countRecords(pdb, id) : null;
  // Die UHS-Belegung nur, solange der Rahmeneinsatz läuft (Spezifikation 22).
  const uhsOccupancy = await loadUhsOccupancy(
    db,
    frameOperation.status === "active" ? pdb : null,
    id,
  );
  const note = await getNote(db, id);

  // Ein Einzeleinsatz führt sein ETB im Einsatz; das Dashboard zeigt beide als eines.
  const entries: JournalEntry[] = [
    ...(await listEntries(db, id)),
    ...(frameOperation.kind === "single"
      ? await listIncidentEntriesOf(db, id)
      : []),
  ]
    .sort(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() || b.number - a.number,
    )
    .slice(0, JOURNAL_LIMIT);

  return {
    frameOperation: {
      id,
      number: frameOperation.number,
      name: frameOperation.name,
      status: frameOperation.status,
      exercise: frameOperation.exercise,
      startedAt: frameOperation.startedAt.toISOString(),
    },
    vehicles: vehicles.map((v) => ({
      id: v.id,
      callSign: v.callSign,
      vehicleType: v.vehicleType,
      organizationalUnitName: v.organizationalUnitName,
      crew: v.crew,
      status: v.status,
      statusChangedAt: v.statusChangedAt.toISOString(),
      speechRequest: v.speechRequest,
      incidentNumber: v.incidentId
        ? (incidentNumber.get(v.incidentId) ?? null)
        : null,
      stagingRoomName: roomOfVehicle.get(v.id) ?? null,
      foreign: v.vehicleId === null,
    })),
    incidents: incidents.map((i) => ({
      id: i.id,
      number: i.number,
      title: i.title,
      keyword: i.keyword,
      address: i.address,
      sectionName: i.sectionId ? (sectionName.get(i.sectionId) ?? null) : null,
      callSigns: vehicles
        .filter((v) => v.incidentId === i.id)
        .map((v) => v.callSign),
      reportedAt: i.reportedAt.toISOString(),
      openedAt: i.openedAt.toISOString(),
      closedAt: i.closedAt ? i.closedAt.toISOString() : null,
      patients: lagePatients?.filter((p) => p.incidentId === i.id).length ?? 0,
    })),
    strength: {
      total: {
        leaders: total.leaders,
        subLeaders: total.subLeaders,
        crew: total.crew,
        additionalPersonnel: total.additionalPersonnel,
        stationCount: total.stationCount,
        oldestReportedAt: total.oldestReportedAt?.toISOString() ?? null,
      },
      stations: stations.map((s) => {
        const latest = latestValidReport(
          reports.filter((r) => r.stationId === s.id),
        );
        return {
          name: s.name,
          latest: latest
            ? {
                leaders: latest.leaders,
                subLeaders: latest.subLeaders,
                crew: latest.crew,
                additionalPersonnel: latest.additionalPersonnel,
                reportedAt: latest.reportedAt.toISOString(),
              }
            : null,
        };
      }),
    },
    patients:
      counts && lagePatients
        ? {
            open: counts.open,
            total: counts.total,
            withoutIncident: lagePatients.filter((p) => !p.incidentId).length,
          }
        : null,
    journal: entries.map((e) => ({
      id: e.id,
      numberLabel: entryNumberLabel(e, frameOperation),
      createdAt: e.createdAt.toISOString(),
      text: e.text,
      manual: e.type === "manuell",
      annulled: e.state === "annulliert",
      author: e.author,
      sender: e.sender,
      recipient: e.recipient,
      channel: e.channel,
    })),
    uhs: [...uhsOccupancy.values()],
    stagingRooms: stations
      .filter((s) => s.kind === "bereitstellungsraum")
      .map((room) => ({
        name: room.name,
        vehicles: openStays
          .filter((s) => s.stationId === room.id)
          .map((s) => ({
            vehicleId: s.vehicleId,
            arrivedAt: s.arrivedAt.toISOString(),
          })),
      })),
    note: note && {
      text: note.text,
      updatedAt: note.updatedAt.toISOString(),
      updatedBy: note.updatedBy,
    },
    map: await loadMap(db, frameOperation, stations, openStays, uhsOccupancy),
  };
}

/**
 * Die Lagekarte wie im Hauptfenster, aber ohne Bearbeiten: Kartenzeichen
 * mit Fahrzeug, Einsatz, Raum und UHS, Bereiche und sichtbare Ebenen;
 * abgeschlossene Einsatzstellen nicht. Keine Traccar-Gerätenummern.
 */
async function loadMap(
  db: Db,
  frameOperation: FrameOperation,
  stations: Station[],
  openStays: StagingStay[],
  uhsOccupancy: Map<string, UhsStationOccupancy>,
): Promise<DashboardMap> {
  const id = frameOperation.id;
  const vehicles = await listSymbolVehicles(db, id);
  const incidents = await listSymbolIncidents(db, id);
  const rooms = new Map(
    stations
      .filter((s) => s.kind === "bereitstellungsraum" && s.mapSymbolId)
      .map((room) => [
        room.mapSymbolId as string,
        {
          name: room.name,
          vehicles: openStays.filter((s) => s.stationId === room.id).length,
        },
      ]),
  );
  const uhs = new Map(
    stations
      .filter((s) => s.mapSymbolId && uhsOccupancy.has(s.id))
      .map((s) => [
        s.mapSymbolId as string,
        {
          name: s.name,
          detail: uhsSummary(uhsOccupancy.get(s.id) as UhsOccupancyView),
        },
      ]),
  );
  return {
    tileUrl: mapTileUrl(),
    frameOperationDefaultView: frameOperation.defaultView,
    organizationDefaultView: await readOrganizationDefaultView(db),
    symbols: withClosedIncidents(
      (await listMapSymbols(db, id)).map((s) => ({
        id: s.id,
        lat: s.lat,
        lng: s.lng,
        composition: s.composition,
        positionSource: s.positionSource,
        reportedAt: s.reportedAt,
        vehicle: vehicles.get(s.id) ?? null,
        incident: incidents.get(s.id) ?? null,
        stagingRoom: rooms.get(s.id) ?? null,
        uhs: uhs.get(s.id) ?? null,
      })),
      false,
    ),
    areas: (await listAreas(db, id)).map((a) => ({
      id: a.id,
      geometry: a.geometry,
      color: a.color,
      opacity: a.opacity,
      label: a.label,
    })),
    kmlOverlays: (await listKmlOverlays(db, id))
      .filter((o) => o.visible)
      .map((o) => ({ id: o.id, content: o.content, visible: true })),
    imageOverlays: (await listImageOverlays(db, id))
      .filter((o) => o.visible)
      .map((o) => ({
        id: o.id,
        imageUrl: `/rahmeneinsaetze/${id}/overlays/${o.id}?v=${overlayCacheToken(o.filePath)}`,
        placement: o.placement,
        aspect: o.widthPx / o.heightPx,
        visible: true,
      })),
  };
}
