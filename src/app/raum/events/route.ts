import { NextResponse } from "next/server";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import { currentRoomDevice } from "@/server/staging/room-session";

const LIVE_CONNECTIONS_PER_ROOM_DEVICE = 5;

/**
 * SSE-Strom des Raumgeräts bzw. BR-Tablets: Änderungen am Rahmeneinsatz
 * seines Raums, solange es dort angemeldet bzw. zugeteilt ist.
 */
export async function GET() {
  const device = await currentRoomDevice();
  if (!device) return new NextResponse("Kein Zugang", { status: 403 });
  const release = openLiveConnection(
    `room:${device.id}`,
    LIVE_CONNECTIONS_PER_ROOM_DEVICE,
  );
  if (!release) {
    return new NextResponse("Zu viele Live-Verbindungen", { status: 429 });
  }
  return frameOperationEventStream({
    subscribe: (notify) =>
      subscribeFrameOperation(device.frameOperationId, notify),
    stillAllowed: async () => {
      const now = await currentRoomDevice();
      return now?.id === device.id && now.stationId === device.stationId;
    },
    onClose: release,
  });
}
