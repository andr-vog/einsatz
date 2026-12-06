"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import {
  deleteExercise,
  markAsExercise,
} from "@/server/frame-operations/exercises";
import { patientKeyStore } from "@/server/patient-records/key-store";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import { ValidationError } from "@/server/validation";

const SECOND_FACTOR_NEEDED =
  "Übungen kennzeichnen und löschen nur nach Anmeldung mit zweitem Faktor. Bitte ab- und neu anmelden.";

/**
 * Übungen kennzeichnet und löscht nur ein Admin, dessen Sitzung mit zweitem
 * Faktor entstand: Löschen ist endgültig.
 */
async function asAdminWithSecondFactor(
  change: (actor: string) => Promise<void>,
): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  const token = await currentSessionToken();
  if (!token || !(await sessionHasSecondFactor(getDb(), token))) {
    return { error: SECOND_FACTOR_NEEDED };
  }
  try {
    await change(admin.username);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin/uebungen");
  return {};
}

/** Kennzeichnet einen Rahmeneinsatz von vor den Übungen nachträglich als Übung. */
export async function markAsExerciseAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return asAdminWithSecondFactor(async (actor) => {
    await markAsExercise(getDb(), frameOperationId, actor);
  });
}

/**
 * Löscht eine Übung vollständig. `confirmedNumber` ist die Nummer, die der
 * Admin zur Bestätigung abgetippt hat; sie muss zur Übung passen.
 */
export async function deleteExerciseAction(
  frameOperationId: string,
  confirmedNumber: string,
): Promise<ActionResult> {
  return asAdminWithSecondFactor(async (actor) => {
    await deleteExercise(
      {
        db: getDb(),
        patient: patientRecordsEnabled()
          ? { pdb: getPatientDb(), keys: patientKeyStore() }
          : null,
      },
      frameOperationId,
      actor,
      confirmedNumber,
    );
  });
}
