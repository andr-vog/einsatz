"use server";

import type { ActionResult } from "@/app/action-result";
import { requireRight } from "@/server/auth/current-user";
import { findPatientRecords } from "@/server/patient-records/disclosure";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  browserLabel,
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { ValidationError } from "@/server/validation";

/** Ein Treffer der Suche, wie er an den Client geht. */
export interface PatientRecordHitItem {
  frameOperationId: string;
  frameOperationName: string;
  number: number;
  kind: string;
  createdAt: string;
  name: string;
  birthDate: string | null;
}

export type SearchResult = ActionResult & { hits?: PatientRecordHitItem[] };

/**
 * Sucht für eine Auskunft die Protokolle eines Patienten (Spezifikation 20,
 * Entscheidung 13): nur Admin und Führung mit zweitem Faktor. Die Suchbegriffe
 * gehen als Action, nicht in der Adresse, damit kein Name in Logs landet.
 */
export async function searchPatientRecordsAction(query: {
  nachname: string;
  vorname?: string;
  geburtsdatum?: string;
}): Promise<SearchResult> {
  const user = await requireRight("einsätze-führen");
  if (!(await sessionMaySeePatients())) {
    return { error: "Die Auskunft braucht eine Anmeldung mit zweitem Faktor." };
  }
  if (!patientRecordsEnabled()) {
    return { error: "Das Patientenprotokoll ist nicht eingerichtet." };
  }
  if (typeof query !== "object" || query === null) {
    return { error: "Ungültige Suche." };
  }
  try {
    const hits = await findPatientRecords(
      patientContext(),
      { user, browser: await browserLabel() },
      query,
    );
    return {
      hits: hits.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
    };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}
