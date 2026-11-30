"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { plannedStartFromInput } from "@/frame-operations/planned-start";
import type { Db } from "@/server/db/db";
import { changePlannedStart } from "@/server/frame-operations/create-frame-operation";
import {
  closeFrameOperation,
  markFrameOperationNotConducted,
  openPreparedFrameOperation,
  reopenFrameOperation,
} from "@/server/frame-operations/frame-operation-lifecycle";
import { expandToFrameOperation } from "@/server/incidents/single-incident";
import { ValidationError } from "@/server/validation";
import { frameOperationAction } from "./[id]/frame-operation-action";

export async function closeFrameOperationAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, closeFrameOperation);
}

export async function reopenFrameOperationAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, reopenFrameOperation);
}

/** „Dienst eröffnen“: aus der Vorbereitung aktiv, mit dem ersten ETB-Eintrag. */
export async function openPreparedFrameOperationAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, openPreparedFrameOperation);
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
async function changeStatus(
  frameOperationId: string,
  change: (db: Db, frameOperationId: string, actor: string) => Promise<void>,
): Promise<ActionResult> {
  const result = await frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await change(db, frameOperationId, user.username);
      return frameOperationId;
    },
  );
  if (!result.error) revalidatePath("/rahmeneinsaetze");
  return result;
}
