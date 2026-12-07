import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { listIncidents } from "@/server/incidents/incidents";
import { currentRoomDevice } from "@/server/staging/room-session";
import {
  arrivalChoices,
  listStagingStays,
  stayView,
} from "@/server/staging/staging-stays";
import { listStations } from "@/server/strength/stations";
import { RoomSignedOut } from "@/staging/RoomDevicePages";
import { StagingRoomView } from "@/staging/StagingRoomView";
import {
  acceptVehicleAsRoomAction,
  departVehicleAsRoomAction,
} from "./actions";

/**
 * Die Raumansicht eines Raumgeräts (Raumkonto, Spezifikation 19): nur dieser
 * Raum. Als Abgangsziel nur Nummer und Stichwort der offenen Einsätze und die
 * Namen der anderen Räume.
 */
export default async function RaumPage() {
  const device = await currentRoomDevice();
  if (!device) {
    // Ein Funktionskonto ohne Zuteilung wartet auf seiner Startseite.
    if ((await getCurrentUser())?.role === "funktion") redirect("/geraet");
    return <RoomSignedOut />;
  }
  const db = getDb();
  const id = device.frameOperationId;
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation) return <RoomSignedOut />;
  const rooms = (await listStations(db, id)).filter(
    (s) => s.kind === "bereitstellungsraum",
  );

  return (
    <StagingRoomView
      frameOperationId={id}
      frameOperationName={frameOperation.name}
      room={{ id: device.stationId, name: device.roomName }}
      readOnly={false}
      stays={(await listStagingStays(db, id))
        .filter((s) => s.stationId === device.stationId)
        .map(stayView)}
      incidents={(await listIncidents(db, id))
        .filter((i) => !i.closedAt)
        .map((i) => ({ id: i.id, number: i.number, title: i.keyword ?? "" }))}
      otherRooms={rooms
        .filter((r) => r.id !== device.stationId)
        .map((r) => ({ id: r.id, name: r.name }))}
      {...(await arrivalChoices(db))}
      onAccept={acceptVehicleAsRoomAction}
      onDepart={departVehicleAsRoomAction}
      device={{ label: device.tabletName ?? `Raumgerät ${device.number}` }}
    />
  );
}
