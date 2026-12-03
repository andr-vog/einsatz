import { NextResponse } from "next/server";
import { getDb } from "@/server/db/pg";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import { findRoomDevice } from "@/server/staging/room-devices";
import { roomDeviceToken } from "@/server/staging/room-session";

const LIVE_CONNECTIONS_PER_ROOM_DEVICE = 5;

/** SSE-Strom des Raumgeräts: Änderungen am Rahmeneinsatz seines Raums. */
export async function GET() {
  const token = await roomDeviceToken();
  const device = token ? await findRoomDevice(getDb(), token) : null;
  if (!token || !device)
    return new NextResponse("Kein Zugang", { status: 403 });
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
    stillAllowed: async () =>
      (await findRoomDevice(getDb(), token))?.id === device.id,
    onClose: release,
  });
}
