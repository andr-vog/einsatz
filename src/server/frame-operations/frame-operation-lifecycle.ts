import { NO_ROUTE } from "@/journal/entry-route";
import type { Db, Queryable } from "@/server/db/db";
import { appendEntry } from "@/server/journal/journal";
import { assertUuid } from "@/server/validation";
import { deleteAllViewLinks } from "@/server/viewlinks/view-links";
import { OPERATION_OPENED_ENTRY_TEXT } from "./create-frame-operation";
import {
  getFrameOperation,
  lockFrameOperation,
  setFrameOperationStatus,
} from "./frame-operations";

/** Automatischer ETB-Eintrag beim Abschließen eines Rahmeneinsatzes. */
export const OPERATION_CLOSED_ENTRY_TEXT = "Rahmeneinsatz geschlossen";

export async function closeFrameOperation(db: Db, id: string): Promise<void> {
  await transition(db, id, {
    from: "active",
    to: "closed",
    text: OPERATION_CLOSED_ENTRY_TEXT,
    type: "rahmeneinsatz-geschlossen",
  });
}

export async function reopenFrameOperation(db: Db, id: string): Promise<void> {
  await transition(db, id, {
    from: "closed",
    to: "active",
    text: OPERATION_OPENED_ENTRY_TEXT,
    type: "rahmeneinsatz-eröffnet",
  });
}

async function transition(
  db: Db,
  id: string,
  change: {
    from: "active" | "closed";
    to: "active" | "closed";
    text: string;
    type: "rahmeneinsatz-geschlossen" | "rahmeneinsatz-eröffnet";
  },
): Promise<void> {
  assertUuid(id);
  await db.transaction(async (tx: Queryable) => {
    // Rahmeneinsatz-Zeile sperren, damit parallele Übergänge nicht denselben
    // Meilenstein doppelt schreiben (Status prüfen erst nach der Sperre).
    await lockFrameOperation(tx, id);
    const frameOperation = await getFrameOperation(tx, id);
    if (frameOperation?.status !== change.from) return; // kein No-op-Meilenstein
    await setFrameOperationStatus(tx, id, change.to);
    if (change.to === "closed") {
      // Alte Links dürfen auch nach „Wieder öffnen" nicht mehr funktionieren.
      await deleteAllViewLinks(tx, id);
    }
    await appendEntry(tx, {
      frameOperationId: id,
      text: change.text,
      type: change.type,
      author: null,
      route: NO_ROUTE,
    });
  });
}
