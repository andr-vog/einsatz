"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import { getDb } from "@/server/db/pg";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import { redeemPatientCode } from "@/server/patient-records/patient-devices";
import { setPatientCookie } from "@/server/patient-records/patient-session";
import { ValidationError } from "@/server/validation";

/**
 * Löst den Code aus dem QR-Code ein, setzt das Cookie des Geräts und führt in
 * die Protokollliste. Ein UHS-Gerät legt dabei seine PIN fest, ein
 * Helfergerät nennt den Namen des Helfers. Braucht keine Anmeldung: Der Code
 * ist sie.
 */
export async function redeemPatientCodeAction(
  code: string,
  input: { pin?: string; holderName?: string },
): Promise<ActionResult> {
  if (!patientRecordsEnabled()) {
    return { error: "Das Patientenprotokoll ist nicht eingerichtet." };
  }
  let frameOperationId: string;
  try {
    const device = await redeemPatientCode(getDb(), {
      code,
      pin: input?.pin,
      holderName: input?.holderName,
    });
    await setPatientCookie(device.token);
    frameOperationId = device.frameOperationId;
  } catch (err) {
    if (err instanceof ValidationError) return { error: err.message };
    throw err;
  }
  // Die Führung sieht das neue Gerät in der Übersicht.
  publishFrameOperationChanged(frameOperationId);
  redirect("/patienten");
}
