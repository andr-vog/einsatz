import { notFound } from "next/navigation";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listIncidents } from "@/server/incidents/incidents";
import { listOrganizationalUnits } from "@/server/masterdata/organizational-units";
import { activeVehicleTypeNames } from "@/server/masterdata/vehicle-types";
import { listVehicles } from "@/server/masterdata/vehicles";
import { listStagingStays } from "@/server/staging/staging-stays";
import { listStations } from "@/server/strength/stations";
import { StagingRoomView } from "@/staging/StagingRoomView";
import {
  acceptVehicleAction,
  departVehicleAction,
} from "../../staging-actions";

/**
 * Die Ansicht eines Bereitstellungsraums (Spezifikation 19): Annahme und
 * Abgang von Fahrzeugen, ohne Karte, für Smartphone und Tablet. Dieselben
 * Rechte wie die Lageansicht.
 */
export default async function BereitstellungsraumPage({
  params,
}: {
  params: Promise<{ id: string; stationId: string }>;
}) {
  const { id, stationId } = await params;
  await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!isUuid(id) || !isUuid(stationId)) notFound();
  const db = getDb();
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation) notFound();
  const rooms = (await listStations(db, id)).filter(
    (s) => s.kind === "bereitstellungsraum",
  );
  const room = rooms.find((s) => s.id === stationId);
  if (!room) notFound();

  const units = await listOrganizationalUnits(db);
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const stays = (await listStagingStays(db, id)).filter(
    (s) => s.stationId === room.id,
  );

  return (
    <StagingRoomView
      frameOperationId={id}
      frameOperationName={frameOperation.name}
      room={{ id: room.id, name: room.name }}
      readOnly={frameOperation.status === "closed"}
      stays={stays.map((s) => ({
        id: s.id,
        callSign: s.callSign,
        vehicleType: s.vehicleType,
        organizationalUnitName: s.organizationalUnitName,
        crew: s.crew,
        foreign: s.foreign,
        arrivedAt: s.arrivedAt.toISOString(),
        contactName: s.contactName,
        contactPhone: s.contactPhone,
        note: s.note,
        departedAt: s.departedAt?.toISOString() ?? null,
        departure: s.departure,
      }))}
      incidents={(await listIncidents(db, id))
        .filter((i) => !i.closedAt)
        .map((i) => ({ id: i.id, number: i.number, title: i.title }))}
      otherRooms={rooms
        .filter((r) => r.id !== room.id)
        .map((r) => ({ id: r.id, name: r.name }))}
      vehicleTypes={await activeVehicleTypeNames(db)}
      knownVehicles={(await listVehicles(db))
        .filter((v) => v.active)
        .map((v) => ({
          callSign: v.callSign,
          vehicleType: v.vehicleType,
          organizationalUnitName: v.organizationalUnitId
            ? (unitName.get(v.organizationalUnitId) ?? null)
            : null,
          crew: v.defaultCrew,
        }))}
      organizationalUnitNames={units.filter((u) => u.active).map((u) => u.name)}
      onAccept={acceptVehicleAction.bind(null, id, room.id)}
      onDepart={departVehicleAction}
    />
  );
}
