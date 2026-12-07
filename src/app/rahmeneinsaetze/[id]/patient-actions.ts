"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import { saveFramePatientSettings } from "@/server/patient-records/frame-settings";
import { patientContext } from "@/server/patient-records/patient-session";
import { createRecordArchives } from "@/server/patient-records/record-archives";
import { frameOperationAction } from "./frame-operation-action";

/**
 * Das Patientenprotokoll aus Sicht der Führung: Einstellungen je
 * Rahmeneinsatz und Nachholen der PDF/A. Nur Admin und Führung; Inhalte von
 * Protokollen berühren diese Actions nicht.
 */

const revalidatePatients = (frameOperationId: string) =>
  revalidatePath(`/rahmeneinsaetze/${frameOperationId}/patienten`);

/**
 * Holt die PDF/A der Patientenprotokolle eines abgeschlossenen
 * Rahmeneinsatzes nach, die beim Abschluss nicht entstanden sind
 * (Entscheidung 19). Liest keine Inhalte für den Nutzer.
 */
export async function createRecordArchivesAction(
  frameOperationId: string,
): Promise<ActionResult> {
  const result = await frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationId,
      whenClosed: true,
    },
    async (_db, user) => {
      await createRecordArchives(
        patientContext(),
        frameOperationId,
        actorName(user),
      );
      return frameOperationId;
    },
  );
  if (!result.error) revalidatePatients(frameOperationId);
  return result;
}

/**
 * Stellt das Patientenprotokoll des Rahmeneinsatzes ein: abgeschaltete
 * Protokollarten und ergänzte Felder. Gilt für danach angelegte Protokolle.
 */
export async function saveFramePatientSettingsAction(
  frameOperationId: string,
  settings: unknown,
): Promise<ActionResult> {
  const result = await frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await saveFramePatientSettings(db, {
        frameOperationId,
        settings,
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
  if (!result.error) revalidatePatients(frameOperationId);
  return result;
}
