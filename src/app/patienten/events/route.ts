import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import {
  accountPatientDevice,
  tabletPatientDevice,
} from "@/server/patient-records/patient-devices";
import { sessionMaySeePatients } from "@/server/patient-records/patient-session";

const LIVE_CONNECTIONS_PER_PATIENT_DEVICE = 5;

/**
 * SSE-Strom eines UHS- oder Helfergeräts: „hat sich geändert“ für seinen
 * Rahmeneinsatz, ohne Inhalte; das Gerät lädt danach, was es sehen darf.
 * Wer über sein Konto arbeitet, bekommt ihn, solange er auf das Fahrzeug
 * oder in die UHS eingeteilt ist (UHS-Leitung nur mit zweitem Faktor);
 * endet die Einteilung, endet auch die Verbindung. Ein UHS-Tablet bekommt
 * ihn, solange es seiner UHS zugeteilt ist.
 */
export async function GET() {
  const user = await getCurrentUser();
  const userId = user?.id ?? null;
  // Die Sitzung behält ihren zweiten Faktor, so lange sie besteht.
  const secondFactor = userId ? await sessionMaySeePatients() : false;
  const find = async () => {
    if (!userId) return null;
    // UHS-Tablet (Funktionskonto): nur mit dem zweiten Faktor des Geräts.
    if (user?.role === "funktion") {
      return secondFactor ? tabletPatientDevice(getDb(), userId) : null;
    }
    const own = await accountPatientDevice(getDb(), userId);
    return own && (!own.needsSecondFactor || secondFactor) ? own : null;
  };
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
