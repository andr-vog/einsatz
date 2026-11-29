import "server-only";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { ActionResult } from "@/app/action-result";
import {
  type FrameOperationRef,
  requireFrameOperationRight,
} from "@/server/auth/current-user";
import type { Right } from "@/server/auth/permissions";
import type { AuthenticatedUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import { ValidationError } from "@/server/validation";

/**
 * Der eine Ort für „dieser Rahmeneinsatz hat sich geändert": revalidiert die
 * Einsatzseite und meldet die Änderung live (SSE) an alle Clients.
 */
export function revalidateFrameOperation(frameOperationId: string): void {
  revalidatePath(`/rahmeneinsaetze/${frameOperationId}`);
  publishFrameOperationChanged(frameOperationId);
}

/** Welches Recht eine Rahmeneinsatz-Action braucht, und in welchem Rahmeneinsatz. */
export interface FrameOperationScope {
  right: Right;
  frameOperation: FrameOperationRef;
}

/**
 * Gemeinsamer Ablauf mutierender Rahmeneinsatz-Actions – neben `handleUpload` (die
 * Upload-Routen) der Choke-Point, den die Auth-Tests (S2) absichern, analog
 * zum `guarded` der Nutzerverwaltung: erzwingt Anmeldung und Recht im
 * Rahmeneinsatz (`scope`, für Mitarbeit nur zugewiesene Rahmeneinsätze), führt die
 * Domänenlogik aus, revalidiert danach den Rahmeneinsatz und übersetzt eine
 * Business-{@link ValidationError} einheitlich in einen Formularfehler.
 * Unerwartete Fehler fliegen weiter, außer mit `fallback`: dann werden sie
 * protokolliert und als diese Meldung zurückgegeben (Next-Navigationsfehler
 * wie `redirect` fliegen trotzdem weiter). `run` liefert die `frameOperationId`,
 * die anschließend revalidiert wird.
 */
export async function frameOperationAction(
  scope: FrameOperationScope,
  run: (db: Db, user: AuthenticatedUser) => Promise<string>,
  fallback?: string,
): Promise<ActionResult> {
  const user = await requireFrameOperationRight(
    scope.right,
    scope.frameOperation,
  );
  const db = getDb();
  const { error } = await changeFrameOperation(() => run(db, user), fallback);
  return error === undefined ? {} : { error };
}

/**
 * Der Teil von {@link frameOperationAction} nach der Anmeldung, für Route Handler,
 * die die Sitzung selbst prüfen. `unexpected` unterscheidet einen
 * protokollierten unerwarteten Fehler von einer {@link ValidationError}.
 */
export async function changeFrameOperation(
  run: () => Promise<string>,
  fallback?: string,
): Promise<ActionResult & { unexpected?: true }> {
  let frameOperationId: string;
  try {
    frameOperationId = await run();
  } catch (err) {
    if (err instanceof ValidationError) return { error: err.message };
    if (fallback === undefined) throw err;
    unstable_rethrow(err);
    console.error("Rahmeneinsatz-Action fehlgeschlagen:", err);
    return { error: fallback, unexpected: true };
  }
  revalidateFrameOperation(frameOperationId);
  return {};
}
