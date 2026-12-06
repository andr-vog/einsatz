import { formatPlannedStart } from "@/frame-operations/planned-start";
import { NO_ROUTE } from "@/journal/entry-route";
import type { Db } from "@/server/db/db";
import { appendLogEntry } from "@/server/frame-operation-log/frame-operation-log";
import { appendEntry } from "@/server/journal/journal";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { assertUuid, trimmedText, ValidationError } from "@/server/validation";
import {
  type FrameOperation,
  getFrameOperation,
  insertFrameOperation,
  lockFrameOperation,
} from "./frame-operations";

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
  input: { name: string; description?: string; exercise?: boolean },
): Promise<FrameOperation> {
  const { name, description } = requireNameAndDescription(input);
  return db.transaction(async (tx) => {
    const frameOperation = await insertFrameOperation(tx, {
      name,
      description,
      defaultView: await readOrganizationDefaultView(tx),
      exercise: input.exercise === true,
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
    exercise?: boolean;
  },
): Promise<FrameOperation> {
  const { name, description } = requireNameAndDescription(input);
  const plannedStart = requirePlannedStart(input.plannedStart ?? null);
  return db.transaction(async (tx) => {
    const frameOperation = await insertFrameOperation(tx, {
      name,
      description,
      defaultView: await readOrganizationDefaultView(tx),
      status: "planned",
      plannedStart,
      exercise: input.exercise === true,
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

/**
 * Ändert den geplanten Beginn einer Vorbereitung (auch auf keinen) und hält
 * das im technischen Einsatzprotokoll fest; bleibt er gleich, geschieht
 * nichts. Liegt er in einem anderen Jahr, bekommt der Rahmeneinsatz dort eine
 * neue Nummer. Nach der Eröffnung lässt er sich nicht mehr ändern.
 */
export async function changePlannedStart(
  db: Db,
  id: string,
  plannedStart: Date | null,
  actor: string,
): Promise<void> {
  assertUuid(id);
  const next = requirePlannedStart(plannedStart);
  await db.transaction(async (tx) => {
    if ((await lockFrameOperation(tx, id)) !== "planned") {
      throw new ValidationError(
        "Der geplante Beginn lässt sich nur in der Vorbereitung ändern.",
      );
    }
    const old = await getFrameOperation(tx, id);
    const before = old?.plannedStart ?? null;
    if (before?.getTime() === next?.getTime()) return;
    await tx.query(
      "UPDATE frame_operations SET planned_start = $2 WHERE id = $1",
      [id, next],
    );
    // In ein anderes Jahr verschoben: Die Datenbank vergibt eine neue Nummer.
    const number = (await getFrameOperation(tx, id))?.number;
    const renumbered =
      number && number !== old?.number ? `; neue Nummer ${number}` : "";
    const shown = (time: Date | null) =>
      time ? formatPlannedStart(time) : "ohne";
    await appendLogEntry(tx, {
      frameOperationId: id,
      kind: "geplanter-beginn-geändert",
      actor,
      text: `Geplanter Beginn: ${shown(before)} → ${shown(next)}${renumbered}`,
    });
  });
}

function requirePlannedStart(plannedStart: Date | null): Date | null {
  if (
    plannedStart !== null &&
    (!(plannedStart instanceof Date) || Number.isNaN(plannedStart.getTime()))
  ) {
    throw new ValidationError("Der geplante Beginn ist ungültig.");
  }
  return plannedStart;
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
