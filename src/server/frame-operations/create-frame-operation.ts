import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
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
  const { name, description } = requireNameAndDescription(input);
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

/**
 * Legt einen Rahmeneinsatz in Vorbereitung an („Dienst vorbereiten“): ohne
 * ETB-Eintrag, mit „Dienst vorbereitet“ im technischen Einsatzprotokoll und
 * dem Standardausschnitt der Organisation. Das ETB beginnt mit „Dienst
 * eröffnen“.
 */
export async function prepareFrameOperation(
  db: Db,
  input: {
    name: string;
    description?: string;
    plannedStart?: Date | null;
    actor: string;
  },
): Promise<FrameOperation> {
  const { name, description } = requireNameAndDescription(input);
  const plannedStart = input.plannedStart ?? null;
  if (
    plannedStart !== null &&
    (!(plannedStart instanceof Date) || Number.isNaN(plannedStart.getTime()))
  ) {
    throw new ValidationError("Der geplante Beginn ist ungültig.");
  }
  return db.transaction(async (tx) => {
    const frameOperation = await insertFrameOperation(tx, {
      name,
      description,
      defaultView: await readOrganizationDefaultView(tx),
      status: "planned",
      plannedStart,
    });
    await appendLogEntry(tx, {
      frameOperationId: frameOperation.id,
      kind: "dienst-vorbereitet",
      actor: input.actor,
      text: "Dienst vorbereitet",
    });
    return frameOperation;
  });
}

function requireNameAndDescription(input: {
  name: string;
  description?: string;
}): { name: string; description: string | null } {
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
  return { name, description };
}
