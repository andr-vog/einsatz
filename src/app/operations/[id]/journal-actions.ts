"use server";

import type { ActionResult } from "@/app/action-result";
import type { EntryContent } from "@/journal/entry-route";
import { appendEntry, requireEntryContent } from "@/server/journal/journal";
import { annulEntry, correctEntry } from "@/server/journal/journal-history";
import { operationOfEntry } from "@/server/operations/operation-of";
import { operationAction } from "./operation-action";

export async function addJournalEntryAction(
  operationId: string,
  content: EntryContent,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationId },
    async (db, user) => {
      // Geprüft vor dem Aufteilen, damit `null` eine Meldung ergibt; appendEntry
      // prüft für alle übrigen Aufrufer noch einmal.
      const { text, ...route } = requireEntryContent(content);
      await db.transaction((tx) =>
        appendEntry(tx, {
          operationId,
          text,
          type: "manuell",
          author: user.username,
          route,
        }),
      );
      return operationId;
    },
  );
}

export async function correctEntryAction(
  entryId: string,
  content: EntryContent,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationOfEntry(entryId) },
    async (db, user) => {
      const entry = await correctEntry(db, entryId, content, user.username);
      return entry.operationId;
    },
  );
}

export async function annulEntryAction(entryId: string): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationOfEntry(entryId) },
    async (db) => {
      const entry = await annulEntry(db, entryId);
      return entry.operationId;
    },
  );
}
