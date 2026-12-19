"use client";

import { useSyncExternalStore } from "react";
import type { ActionResult } from "@/app/action-result";
import type { DeviceEntryInput } from "./device-entry";
import type { EntryContent } from "./entry-route";
import {
  dequeue,
  enqueue,
  type JournalTarget,
  noQueuedEntries,
  QUEUE_STORAGE_FAILED,
  type QueuedEntry,
  queuedEntries,
  subscribeQueue,
} from "./offline-queue";

/**
 * So lange wartet ein neuer Eintrag auf die Antwort des Servers, bevor er in
 * die Warteschlange geht: Steht das WLAN im ELW, aber dahinter fehlt das
 * Internet, meldet der Browser „online“, und der Aufruf hängt. Kommt die
 * Antwort doch noch, verdoppelt der Nachversand nichts (gleiche Kennung).
 */
export const SEND_TIMEOUT_MS = 10_000;

export type AddJournalEntry = (
  content: EntryContent,
  device?: DeviceEntryInput,
) => Promise<ActionResult>;

/** Ergebnis eines neuen Eintrags: angekommen, abgewiesen oder in der Warteschlange. */
export type AddResult = ActionResult & { queued?: true };

/**
 * Der Offline-Modus eines ETB: Ein neuer Eintrag geht wie bisher an den
 * Server; fehlt die Verbindung (der Browser meldet offline oder der Aufruf
 * scheitert), wartet er auf dem Gerät und geht von selbst nach, sobald das
 * Netz zurück ist (das Nachsenden übernimmt `useOfflineSync` der
 * Lageansicht, für alle ETB des Geräts). `target` ist das ETB, in das ein
 * neuer Eintrag gehört; er behält es, auch wenn sich bis zum Nachsenden etwas
 * ändert. Ohne `author` (niemand angemeldet, etwa im Test) gibt es keine
 * Warteschlange.
 */
export function useOfflineJournal(
  journalId: string,
  target: JournalTarget,
  author: string | undefined,
  onAdd: AddJournalEntry,
) {
  const all = useSyncExternalStore(
    subscribeQueue,
    queuedEntries,
    noQueuedEntries,
  );
  const waiting = all.filter((e) => e.journalId === journalId);

  const add = async (content: EntryContent): Promise<AddResult> => {
    if (!author) return onAdd(content);
    // Erfasst ist er beim Absenden, nicht erst, wenn das Warten auf den
    // Server aufgibt: Sonst fiele ein Eintrag kurz vor dem Abschluss danach.
    const recordedAt = new Date().toISOString();
    const device: DeviceEntryInput = {
      id: crypto.randomUUID(),
      recordedAt: null,
      author,
    };
    // Erst wenn er wirklich auf dem Gerät liegt, gilt er als zwischengespeichert.
    const wait = (): AddResult => {
      try {
        enqueue({
          journalId,
          target,
          content,
          device: { ...device, recordedAt },
        });
      } catch {
        return { error: QUEUE_STORAGE_FAILED };
      }
      return { queued: true };
    };
    if (!navigator.onLine) return wait();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), SEND_TIMEOUT_MS);
    });
    try {
      return await Promise.race([onAdd(content, device), timeout]);
    } catch {
      return wait();
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    /** Die wartenden und die abgewiesenen Einträge dieses ETB, älteste zuerst. */
    waiting: waiting as readonly QueuedEntry[],
    add,
    /** Verwirft einen Eintrag der Warteschlange endgültig. */
    discard: dequeue,
  };
}
