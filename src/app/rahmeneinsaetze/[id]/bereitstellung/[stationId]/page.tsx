import { notFound } from "next/navigation";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listIncidents } from "@/server/incidents/incidents";
import {
  arrivalChoices,
  listStagingStays,
  stayView,
} from "@/server/staging/staging-stays";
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

  const stays = (await listStagingStays(db, id)).filter(
    (s) => s.stationId === room.id,
  );

  return (
    <StagingRoomView
      frameOperationId={id}
      frameOperationName={frameOperation.name}
      room={{ id: room.id, name: room.name }}
      readOnly={frameOperation.status === "closed"}
      stays={stays.map(stayView)}
      incidents={(await listIncidents(db, id))
        .filter((i) => !i.closedAt)
        .map((i) => ({ id: i.id, number: i.number, title: i.title }))}
      otherRooms={rooms
        .filter((r) => r.id !== room.id)
        .map((r) => ({ id: r.id, name: r.name }))}
      {...(await arrivalChoices(db))}
      onAccept={acceptVehicleAction.bind(null, id, room.id)}
      onDepart={departVehicleAction}
    />
  );
}
