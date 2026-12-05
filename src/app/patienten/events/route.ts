import { NextResponse } from "next/server";
import { getDb } from "@/server/db/pg";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import { findPatientDevice } from "@/server/patient-records/patient-devices";
import { patientDeviceToken } from "@/server/patient-records/patient-session";

const LIVE_CONNECTIONS_PER_PATIENT_DEVICE = 5;

/**
 * SSE-Strom eines UHS- oder Helfergeräts: „hat sich geändert“ für seinen
 * Rahmeneinsatz, ohne Inhalte; das Gerät lädt danach, was es sehen darf.
 */
export async function GET() {
  const token = await patientDeviceToken();
  // Die Live-Verbindung ist keine Benutzung: Sie hält das Gerät nicht angemeldet.
  const find = (t: string) =>
    findPatientDevice(getDb(), t, new Date(), { use: false });
  const device = token ? await find(token) : null;
  if (!token || !device) {
    return new NextResponse("Kein Zugang", { status: 403 });
  }
  const release = openLiveConnection(
    `patient:${device.id}`,
    LIVE_CONNECTIONS_PER_PATIENT_DEVICE,
  );
  if (!release) {
    return new NextResponse("Zu viele Live-Verbindungen", { status: 429 });
  }
  return frameOperationEventStream({
    subscribe: (notify) =>
      subscribeFrameOperation(device.frameOperationId, notify),
    stillAllowed: async () => (await find(token))?.id === device.id,
    onClose: release,
  });
}
