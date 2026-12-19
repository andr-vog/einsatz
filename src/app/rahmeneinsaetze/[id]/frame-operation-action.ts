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
import type { Db, Queryable } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import { FRAME_OPERATION_CLOSED } from "@/server/frame-operations/frame-operations";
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
  /**
   * Ob die Action auch einen abgeschlossenen Rahmeneinsatz annimmt; sonst
   * weist {@link frameOperationAction} sie ab. Nur für die Übergänge selbst
   * und das Archiv.
   */
  whenClosed?: true;
  /**
   * Ein offline erfasster ETB-Eintrag (Nachtrag nach Abschluss): Er darf auch
   * in einen abgeschlossenen Rahmeneinsatz, von jedem, der bis zum Abschluss
   * in dessen Führung eingeteilt war; ob er noch angenommen wird, entscheidet
   * die Domänenlogik (`appendEntry`).
   */
  lateEntry?: boolean;
}

/**
 * Gemeinsamer Ablauf mutierender Rahmeneinsatz-Actions – neben `handleUpload` (die
 * Upload-Routen) der Choke-Point, den die Auth-Tests (S2) absichern, analog
 * zum `guarded` der Nutzerverwaltung: erzwingt Anmeldung und Recht im
 * Rahmeneinsatz (`scope`, für Führungsassistenz nur die ihrer Einteilung), führt die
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
    { lateEntry: scope.lateEntry },
  );
  const db = getDb();
  if (
    !scope.whenClosed &&
    !scope.lateEntry &&
    (await isFrameOperationClosed(db, scope.frameOperation))
  ) {
    return { error: FRAME_OPERATION_CLOSED };
  }
  const { error } = await changeFrameOperation(() => run(db, user), fallback);
  return error === undefined ? {} : { error };
}

/**
 * Ob der Rahmeneinsatz abgeschlossen ist: Dann ist er Dokumentation und nimmt
 * keine Änderung mehr an, gleich, was die Oberfläche anbietet. Ein unbekannter
 * gilt nicht als abgeschlossen; den weist die Domänenlogik selbst ab.
 */
export async function isFrameOperationClosed(
  db: Queryable,
  frameOperation: FrameOperationRef,
): Promise<boolean> {
  const id =
    typeof frameOperation === "function"
      ? await frameOperation(db)
      : frameOperation;
  if (id === null || !isUuid(id)) return false;
  const { rows } = await db.query<{ status: string }>(
    "SELECT status FROM frame_operations WHERE id = $1",
    [id],
  );
  return rows[0]?.status === "closed";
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
