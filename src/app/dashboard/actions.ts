"use server";

import type { ActionResult } from "@/app/action-result";
import { frameOperationAction } from "@/app/rahmeneinsaetze/[id]/frame-operation-action";
import { requireRight } from "@/server/auth/current-user";
import { actorName } from "@/server/auth/users";
import {
  createDashboard,
  deleteDashboard,
  saveDashboard,
} from "@/server/dashboards/dashboards";
import { getDb } from "@/server/db/pg";
import { publishAllFrameOperationsChanged } from "@/server/events/frame-operation-events";
import { saveNote } from "@/server/notes/frame-operation-notes";
import { ValidationError } from "@/server/validation";

/**
 * Dashboards anlegen, ändern und löschen (Spezifikation 23, Entscheidung 4):
 * nur Admin und Führung. Offene Dashboard-Fenster hängen am Live-Strom ihres
 * Rahmeneinsatzes und laden nach jeder Änderung neu.
 */
async function guarded<T extends object>(
  fn: (actor: string) => Promise<T>,
): Promise<T | ActionResult> {
  const user = await requireRight("einsätze-führen");
  try {
    const result = await fn(actorName(user));
    publishAllFrameOperationsChanged();
    return result;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}

/** Legt ein Dashboard an, leer nach „Standard“ der App oder als Kopie; liefert seine ID. */
export async function createDashboardAction(
  name: string,
  copyOf: string | null,
): Promise<ActionResult & { id?: string }> {
  return guarded(async (actor) => {
    const created = await createDashboard(getDb(), { name, copyOf, actor });
    return { id: created.id };
  });
}

/** Speichert Name und Aufbau; der Aufbau wird auf dem Server geprüft. */
export async function saveDashboardAction(
  id: string,
  name: string,
  layout: unknown,
): Promise<ActionResult> {
  return guarded(async (actor) => {
    await saveDashboard(getDb(), { id, name, layout, actor });
    return {};
  });
}

/** Löscht ein Dashboard außer „Standard“. */
export async function deleteDashboardAction(id: string): Promise<ActionResult> {
  return guarded(async (actor) => {
    await deleteDashboard(getDb(), { id, actor });
    return {};
  });
}

/**
 * Setzt die Notiz des Rahmeneinsatzes, die der Baustein „Notiz“ zeigt
 * (Admin, Führung); steht im technischen Einsatzprotokoll.
 */
export async function saveNoteAction(
  frameOperationId: string,
  text: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await saveNote(db, { frameOperationId, text, actor: actorName(user) });
      return frameOperationId;
    },
  );
}
