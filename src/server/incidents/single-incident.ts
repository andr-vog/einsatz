import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import {
  frameOperationKind,
  insertFrameOperation,
  lockOpenFrameOperation,
} from "@/server/frame-operations/frame-operations";
import { appendEntry } from "@/server/journal/journal";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { assertUuid, ValidationError } from "@/server/validation";
import {
  type IncidentDetails,
  openIncident,
  requireNewIncident,
} from "./incidents";

/** Der Eintrag im Rahmen-ETB, mit dem ein Einzeleinsatz zum Rahmeneinsatz wird. */
export const EXPANDED_ENTRY_TEXT =
  "Zum Rahmeneinsatz erweitert – bisheriger Einsatz ist Einsatz 1";

/** Wie nah die Karte an eine neue Einsatzstelle heranholt. */
const SITE_ZOOM = 16;

/**
 * Legt einen Einzeleinsatz an: einen aktiven Rahmeneinsatz der Art `single`,
 * benannt nach dem Einsatz, und darin E 1, beides in einer Transaktion. Eine
 * neue Einsatzstelle (nur eine Position; Kartenzeichen gibt es noch keine)
 * wird die Mitte seines Standardausschnitts, sonst gilt der der Organisation.
 */
export async function createSingleIncident(
  db: Db,
  input: IncidentDetails & {
    site?: { lat: number; lng: number } | null;
    freeText?: string | null;
    actor: string;
    /** Übung/Test: der Einzeleinsatz zählt in der Reihe der Übungen. */
    exercise?: boolean;
  },
): Promise<{ frameOperationId: string; incidentId: string }> {
  const checked = requireNewIncident({ ...input, sectionId: null });
  const { site } = checked;
  if (site && "mapSymbolId" in site) {
    throw new ValidationError("Ungültige Einsatzstelle.");
  }
  return db.transaction(async (tx) => {
    const frameOperation = await insertFrameOperation(tx, {
      name: checked.details.title,
      description: null,
      kind: "single",
      exercise: input.exercise === true,
      defaultView: site
        ? { lat: site.lat, lng: site.lng, zoom: SITE_ZOOM }
        : await readOrganizationDefaultView(tx),
    });
    const incident = await openIncident(
      tx,
      { frameOperationId: frameOperation.id, actor: input.actor },
      checked,
    );
    return { frameOperationId: frameOperation.id, incidentId: incident.id };
  });
}

/**
 * „Zum Rahmeneinsatz erweitern“: Aus dem laufenden Einzeleinsatz wird ein
 * Rahmeneinsatz mit E 1; steht im Rahmen-ETB und im technischen Protokoll.
 * Nicht umkehrbar; ist er schon ein Rahmeneinsatz, geschieht nichts.
 */
export async function expandToFrameOperation(
  db: Db,
  id: string,
  actor: string,
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx) => {
    await lockOpenFrameOperation(tx, id);
    if ((await frameOperationKind(tx, id)) !== "single") return;
    await tx.query(
      `UPDATE frame_operations SET kind = 'frame', expanded_at = clock_timestamp()
        WHERE id = $1`,
      [id],
    );
    await appendEntry(tx, {
      frameOperationId: id,
      text: EXPANDED_ENTRY_TEXT,
      type: "rahmeneinsatz-erweitert",
      author: actor,
      route: NO_ROUTE,
    });
    await appendLogEntry(tx, {
      frameOperationId: id,
      kind: "zum-rahmeneinsatz-erweitert",
      actor,
      text: "Einzeleinsatz zum Rahmeneinsatz erweitert",
    });
  });
}
