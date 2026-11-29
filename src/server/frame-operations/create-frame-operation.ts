import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { appendEntry } from "@/server/journal/journal";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { trimmedText, ValidationError } from "@/server/validation";
import { type FrameOperation, insertFrameOperation } from "./frame-operations";

/** Automatischer ETB-Eintrag, der beim Eröffnen eines Rahmeneinsatzes entsteht. */
export const OPERATION_OPENED_ENTRY_TEXT = "Rahmeneinsatz eröffnet";

const MAX_NAME_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 2000;

/**
 * Eröffnet einen Rahmeneinsatz: validiert die Bezeichnung, legt den Rahmeneinsatz an und
 * schreibt atomar den automatischen ETB-Eröffnungseintrag. Der Standardausschnitt
 * der Organisation wird sein Standardausschnitt.
 */
export async function createFrameOperation(
  db: Db,
  input: { name: string; description?: string },
): Promise<FrameOperation> {
  const name = trimmedText(input.name, "Die Bezeichnung", MAX_NAME_LENGTH);
  if (!name) {
    throw new ValidationError("Die Bezeichnung darf nicht leer sein.");
  }
  const description =
    trimmedText(
      input.description ?? "",
      "Die Beschreibung",
      MAX_DESCRIPTION_LENGTH,
    ) || null;

  return db.transaction(async (tx) => {
    const frameOperation = await insertFrameOperation(tx, {
      name,
      description,
      defaultView: await readOrganizationDefaultView(tx),
    });
    await appendEntry(tx, {
      frameOperationId: frameOperation.id,
      text: OPERATION_OPENED_ENTRY_TEXT,
      type: "rahmeneinsatz-eröffnet",
      author: null,
      route: NO_ROUTE,
    });
    return frameOperation;
  });
}
