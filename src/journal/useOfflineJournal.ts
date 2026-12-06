"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { ActionResult } from "@/app/action-result";
import { useOnline } from "@/app/useOnline";
import type { DeviceEntryInput } from "./device-entry";
import type { EntryContent } from "./entry-route";
import {
  dequeue,
  enqueue,
  noQueuedEntries,
  type QueuedEntry,
  queuedEntries,
  subscribeQueue,
  syncQueue,
} from "./offline-queue";

/**
 * So lange wartet ein neuer Eintrag auf die Antwort des Servers, bevor er in
 * die Warteschlange geht: Steht das WLAN im ELW, aber dahinter fehlt das
 * Internet, meldet der Browser „online“, und der Aufruf hängt. Kommt die
 * Antwort doch noch, verdoppelt der Nachversand nichts (gleiche Kennung).
 */
export const SEND_TIMEOUT_MS = 10_000;

/** So oft versucht ein ETB mit wartenden Einträgen es erneut, solange es offen ist. */
export const RETRY_MS = 20_000;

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
 * Netz zurück ist. Ohne `author` (niemand angemeldet, etwa im Test) gibt es
 * keine Warteschlange.
 */
export function useOfflineJournal(
  journalId: string,
  author: string | undefined,
  onAdd: AddJournalEntry,
) {
  const online = useOnline();
  const all = useSyncExternalStore(
    subscribeQueue,
    queuedEntries,
    noQueuedEntries,
  );
  const waiting = all.filter((e) => e.journalId === journalId);
  const pending = waiting.filter((e) => e.error === undefined).length;
  const onAddRef = useRef(onAdd);
  useEffect(() => {
    onAddRef.current = onAdd;
  });

  const sync = useCallback(
    () =>
      syncQueue(journalId, (content, device) =>
        onAddRef.current(content, device),
      ),
    [journalId],
  );

  useEffect(() => {
    if (!online || !author || pending === 0) return;
    void sync();
    const timer = setInterval(() => void sync(), RETRY_MS);
    return () => clearInterval(timer);
  }, [online, author, pending, sync]);

  const add = async (content: EntryContent): Promise<AddResult> => {
    if (!author) return onAdd(content);
    const device: DeviceEntryInput = {
      id: crypto.randomUUID(),
      recordedAt: null,
      author,
    };
    const wait = (): AddResult => {
      enqueue({
        journalId,
        content,
        device: { ...device, recordedAt: new Date().toISOString() },
      });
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
