"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { plannedStartFromInput } from "@/frame-operations/planned-start";
import {
  type ArchiveMail,
  sendArchiveMail,
} from "@/server/archive/archive-mail";
import {
  ARCHIVE_FAILED,
  createArchive,
  RECORD_ARCHIVES_FAILED,
} from "@/server/archive/archives";
import { actorName } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { isUuid } from "@/server/db/uuid";
import { changePlannedStart } from "@/server/frame-operations/create-frame-operation";
import {
  closeFrameOperation,
  markFrameOperationNotConducted,
  openPreparedFrameOperation,
  START_CONFLICTS_CHANGED,
  type StartDecisions,
} from "@/server/frame-operations/frame-operation-lifecycle";
import { expandToFrameOperation } from "@/server/incidents/single-incident";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import { patientContext } from "@/server/patient-records/patient-session";
import { createRecordArchives } from "@/server/patient-records/record-archives";
import { ValidationError } from "@/server/validation";
import {
  frameOperationAction,
  revalidateFrameOperation,
} from "./[id]/frame-operation-action";

/**
 * Schließt einen Rahmeneinsatz endgültig ab und erzeugt gleich danach sein
 * Archiv-PDF und je Patientenprotokoll ein PDF/A (Spezifikation 20,
 * Entscheidung 19). Scheitert nur das, bleibt er abgeschlossen und die
 * Meldung sagt, dass es sich mit „Archiv erzeugen“ nachholen lässt.
 */
export async function closeFrameOperationAction(
  frameOperationId: string,
): Promise<ActionResult> {
  const closed = await changeStatus(frameOperationId, closeFrameOperation);
  if (closed.error) return closed;
  return createArchiveAction(frameOperationId);
}

/**
 * „Archiv erzeugen“: holt das Archiv-PDF eines abgeschlossenen
 * Rahmeneinsatzes und fehlende PDF/A seiner Patientenprotokolle nach.
 */
export async function createArchiveAction(
  frameOperationId: string,
): Promise<ActionResult> {
  const archive = await changeStatus(
    frameOperationId,
    async (db, id, actor) => {
      await createArchive(
        db,
        id,
        actor,
        patientRecordsEnabled() ? getPatientDb() : null,
      );
    },
    ARCHIVE_FAILED,
  );
  if (archive.error || !patientRecordsEnabled()) return archive;
  // Eigene Meldung: Das Archiv-PDF steht, nur PDF/A fehlen.
  return changeStatus(
    frameOperationId,
    async (_db, id, actor) => {
      await createRecordArchives(patientContext(), id, actor);
    },
    RECORD_ARCHIVES_FAILED,
  );
}

/**
 * „Archiv per E-Mail senden“: schickt das Archiv-PDF eines abgeschlossenen
 * Rahmeneinsatzes an die Empfänger und vermerkt den Versand im technischen
 * Einsatzprotokoll. Patientenprotokolle gehen nie per E-Mail.
 */
export async function sendArchiveMailAction(
  frameOperationId: string,
  mail: ArchiveMail,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, (db, id, actor) =>
    sendArchiveMail(db, id, mail, actor),
  );
}

/**
 * „Dienst eröffnen“: aus der Vorbereitung aktiv, mit dem ersten ETB-Eintrag.
 * Wurde dabei etwas aus einem laufenden Rahmeneinsatz übernommen, erfährt
 * auch der es sofort (Live-Aktualisierung). Hat sich dort seit dem Dialog
 * etwas geändert, zeigt die Seite den neuen Stand.
 */
export async function openPreparedFrameOperationAction(
  frameOperationId: string,
  decisions: unknown = { takeOver: [], leave: [] },
): Promise<ActionResult> {
  let others: string[] = [];
  const result = await changeStatus(frameOperationId, async (db, id, actor) => {
    others = await openPreparedFrameOperation(
      db,
      id,
      actor,
      requireStartDecisions(decisions),
    );
  });
  for (const other of others) revalidateFrameOperation(other);
  if (result.error === START_CONFLICTS_CHANGED && isUuid(frameOperationId)) {
    revalidatePath(`/rahmeneinsaetze/${frameOperationId}`);
  }
  return result;
}

/** Die Entscheidungen aus dem Dialog: je zwei Listen von IDs, dazu was er zeigte. */
function requireStartDecisions(raw: unknown): StartDecisions {
  const ids = (value: unknown) =>
    Array.isArray(value) &&
    value.length <= 500 &&
    value.every((id) => typeof id === "string" && isUuid(id));
  if (
    typeof raw !== "object" ||
    raw === null ||
    !ids((raw as StartDecisions).takeOver) ||
    !ids((raw as StartDecisions).leave)
  ) {
    throw new ValidationError("Die Entscheidungen sind ungültig.");
  }
  const { takeOver, leave, seen } = raw as StartDecisions;
  if (seen === undefined) return { takeOver, leave };
  if (
    typeof seen !== "object" ||
    seen === null ||
    Array.isArray(seen) ||
    Object.keys(seen).length > 1000 ||
    Object.entries(seen).some(
      ([id, state]) =>
        !isUuid(id) || typeof state !== "string" || state.length > 5000,
    )
  ) {
    throw new ValidationError("Die Entscheidungen sind ungültig.");
  }
  return { takeOver, leave, seen };
}

/** Ändert den geplanten Beginn einer Vorbereitung („“ für keinen). */
export async function setPlannedStartAction(
  frameOperationId: string,
  plannedStart: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, async (db, id, actor) => {
    if (typeof plannedStart !== "string") {
      throw new ValidationError("Der geplante Beginn muss Text sein.");
    }
    const value = plannedStartFromInput(plannedStart);
    if (value === undefined) {
      throw new ValidationError("Der geplante Beginn ist ungültig.");
    }
    await changePlannedStart(db, id, value, actor);
  });
}

/** „Zum Rahmeneinsatz erweitern“: aus dem Einzeleinsatz wird ein Rahmeneinsatz mit E 1. */
export async function expandToFrameOperationAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, expandToFrameOperation);
}

/** „Nicht durchgeführt“: schließt eine Vorbereitung ab, ohne sie zu eröffnen. */
export async function markNotConductedAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, markFrameOperationNotConducted);
}

// Wie jede Rahmeneinsatz-Action, nur zeigt auch die Übersicht den neuen Stand.
// Übergänge prüfen den Status selbst; auch einen abgeschlossenen nehmen sie an
// (Abschluss ist dann ein No-op, „Archiv erzeugen“ braucht genau ihn).
async function changeStatus(
  frameOperationId: string,
  change: (db: Db, frameOperationId: string, actor: string) => Promise<void>,
  fallback?: string,
): Promise<ActionResult> {
  const result = await frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationId,
      whenClosed: true,
    },
    async (db, user) => {
      await change(db, frameOperationId, actorName(user));
      return frameOperationId;
    },
    fallback,
  );
  if (!result.error) revalidatePath("/rahmeneinsaetze");
  return result;
}
