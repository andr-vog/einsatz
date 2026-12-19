"use server";

import type { ActionResult } from "@/app/action-result";
import type { DeviceEntryInput } from "@/journal/device-entry";
import type { EntryContent } from "@/journal/entry-route";
import type { JournalTarget } from "@/journal/offline-queue";
import { archiveAfterLateEntry } from "@/server/archive/archives";
import { actorName } from "@/server/auth/users";
import { frameOperationOfEntry } from "@/server/frame-operations/frame-operation-of";
import {
  appendEntry,
  requireDeviceEntry,
  requireEntryContent,
} from "@/server/journal/journal";
import { annulEntry, correctEntry } from "@/server/journal/journal-history";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import { frameOperationAction } from "./frame-operation-action";
import { addIncidentEntryAction } from "./incident-actions";

const patientDb = () => (patientRecordsEnabled() ? getPatientDb() : null);

/**
 * Ein neuer Eintrag im ETB des Rahmeneinsatzes. `device` schickt das Gerät mit
 * (Offline-Modus): Kennung gegen doppelten Versand, Erfassungszeit und Name.
 * Ein offline vor dem Abschluss erfasster Eintrag geht bis 24 Stunden danach
 * noch ein (Nachtrag nach Abschluss), und das Archiv bekommt eine neue Fassung.
 */
export async function addJournalEntryAction(
  frameOperationId: string,
  content: EntryContent,
  device?: DeviceEntryInput,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationId,
      lateEntry: true,
    },
    async (db, user) => {
      // Geprüft vor dem Aufteilen, damit `null` eine Meldung ergibt; appendEntry
      // prüft für alle übrigen Aufrufer noch einmal.
      const { text, ...route } = requireEntryContent(content);
      const client = requireDeviceEntry(device, actorName(user));
      const entry = await db.transaction((tx) =>
        appendEntry(tx, {
          frameOperationId,
          text,
          type: "manuell",
          author: actorName(user),
          route,
          client,
        }),
      );
      if (entry.afterClose) {
        await archiveAfterLateEntry(
          db,
          frameOperationId,
          actorName(user),
          patientDb(),
        );
      }
      return frameOperationId;
    },
  );
}

/**
 * Ein Eintrag aus der Offline-Warteschlange, an das ETB, für das er
 * geschrieben wurde: Rahmeneinsatz oder Einsatz (`target`, fest ab der
 * Erfassung). Prüft wie {@link addJournalEntryAction} bzw.
 * `addIncidentEntryAction`; ein unbekanntes Ziel ergibt „Ungültige ID“.
 */
export async function addQueuedEntryAction(
  target: JournalTarget,
  content: EntryContent,
  device: DeviceEntryInput,
): Promise<ActionResult> {
  const { kind, id } = (
    typeof target === "object" && target !== null ? target : {}
  ) as Partial<JournalTarget>;
  if (kind === "einsatz") {
    return addIncidentEntryAction(id as string, content, device);
  }
  return addJournalEntryAction(
    kind === "rahmeneinsatz" ? (id as string) : "",
    content,
    device,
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
