"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import type { Db } from "@/server/db/db";
import {
  closeFrameOperation,
  markFrameOperationNotConducted,
  openPreparedFrameOperation,
  reopenFrameOperation,
} from "@/server/frame-operations/frame-operation-lifecycle";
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

/** „Nicht durchgeführt“: schließt eine Vorbereitung ab, ohne sie zu eröffnen. */
export async function markNotConductedAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return changeStatus(frameOperationId, markFrameOperationNotConducted);
}

// Wie jede Rahmeneinsatz-Action, nur zeigt auch die Übersicht den neuen Status.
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
