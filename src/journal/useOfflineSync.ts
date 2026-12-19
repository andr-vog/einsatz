"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ActionResult } from "@/app/action-result";
import { useOnline } from "@/app/useOnline";
import type { DeviceEntryInput } from "./device-entry";
import type { EntryContent } from "./entry-route";
import {
  type JournalTarget,
  noQueuedEntries,
  queuedEntries,
  subscribeQueue,
  syncQueue,
} from "./offline-queue";

/** So oft versucht es erneut, solange Einträge des angemeldeten Namens warten. */
export const RETRY_MS = 20_000;

/** Schickt einen wartenden Eintrag an sein ETB (`addQueuedEntryAction`). */
export type SendQueuedEntry = (
  target: JournalTarget,
  content: EntryContent,
  device: DeviceEntryInput,
) => Promise<ActionResult>;

/**
 * Sendet die wartenden ETB-Einträge des Geräts nach, sobald Netz da ist, und
 * dann alle {@link RETRY_MS} erneut, solange welche warten: alle, die unter
 * `author` geschrieben wurden, gleich in welchem ETB und welchem
 * Rahmeneinsatz, nicht nur im gerade offenen. Läuft in jeder Lageansicht.
 */
export function useOfflineSync(
  author: string | undefined,
  send: SendQueuedEntry,
  enabled = true,
): void {
  const online = useOnline();
  const all = useSyncExternalStore(
    subscribeQueue,
    queuedEntries,
    noQueuedEntries,
  );
  const pending = all.filter(
    (e) => e.device.author === author && e.error === undefined,
  ).length;
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });

  useEffect(() => {
    if (!enabled || !online || !author || pending === 0) return;
    const sync = () =>
      void syncQueue(author, ({ target, content, device }) =>
        sendRef.current(target, content, device),
      );
    sync();
    const timer = setInterval(sync, RETRY_MS);
    return () => clearInterval(timer);
  }, [enabled, online, author, pending]);
}
