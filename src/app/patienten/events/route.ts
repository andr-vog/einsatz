import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import {
  accountPatientDevice,
  findPatientDevice,
} from "@/server/patient-records/patient-devices";
import { patientDeviceToken } from "@/server/patient-records/patient-session";

const LIVE_CONNECTIONS_PER_PATIENT_DEVICE = 5;

/**
 * SSE-Strom eines UHS- oder Helfergeräts: „hat sich geändert“ für seinen
 * Rahmeneinsatz, ohne Inhalte; das Gerät lädt danach, was es sehen darf.
 * Ein Helfer über sein Konto bekommt ihn, solange er auf das Fahrzeug
 * eingeteilt ist; endet die Einteilung, endet auch die Verbindung.
 */
export async function GET() {
  const token = await patientDeviceToken();
  const userId = token ? null : (await getCurrentUser())?.id;
  // Die Live-Verbindung ist keine Benutzung: Sie hält das Gerät nicht angemeldet.
  const find = () =>
    token
      ? findPatientDevice(getDb(), token, new Date(), { use: false })
      : userId
        ? accountPatientDevice(getDb(), userId)
        : Promise.resolve(null);
  const device = await find();
  if (!device) {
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
    stillAllowed: async () => (await find())?.id === device.id,
    onClose: release,
  });
}
