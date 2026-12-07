"use server";

import type { ActionResult } from "@/app/action-result";
import type { DeviceEntryInput } from "@/journal/device-entry";
import type { EntryContent } from "@/journal/entry-route";
import { actorName } from "@/server/auth/users";
import { frameOperationOfEntry } from "@/server/frame-operations/frame-operation-of";
import {
  appendEntry,
  requireDeviceEntry,
  requireEntryContent,
} from "@/server/journal/journal";
import { annulEntry, correctEntry } from "@/server/journal/journal-history";
import { frameOperationAction } from "./frame-operation-action";

/**
 * Ein neuer Eintrag im ETB des Rahmeneinsatzes. `device` schickt das Gerät mit
 * (Offline-Modus): Kennung gegen doppelten Versand, Erfassungszeit und Name.
 */
export async function addJournalEntryAction(
  frameOperationId: string,
  content: EntryContent,
  device?: DeviceEntryInput,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      // Geprüft vor dem Aufteilen, damit `null` eine Meldung ergibt; appendEntry
      // prüft für alle übrigen Aufrufer noch einmal.
      const { text, ...route } = requireEntryContent(content);
      const client = requireDeviceEntry(device, actorName(user));
      await db.transaction((tx) =>
        appendEntry(tx, {
          frameOperationId,
          text,
          type: "manuell",
          author: actorName(user),
          route,
          client,
        }),
      );
      return frameOperationId;
    },
  );
}

export async function correctEntryAction(
  entryId: string,
  content: EntryContent,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfEntry(entryId),
    },
    async (db, user) => {
      const entry = await correctEntry(db, entryId, content, actorName(user));
      return entry.frameOperationId;
    },
  );
}

export async function annulEntryAction(entryId: string): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfEntry(entryId),
    },
    async (db, user) => {
      const entry = await annulEntry(db, entryId, actorName(user));
      return entry.frameOperationId;
    },
  );
}
