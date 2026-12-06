import type { ActionResult } from "@/app/action-result";
import type { DeviceEntryInput } from "./device-entry";
import type { EntryContent } from "./entry-route";

/**
 * Die Warteschlange des Offline-Modus: neue ETB-Einträge, die dieses Gerät
 * ohne Verbindung geschrieben hat, bis der Server sie angenommen hat. Liegt im
 * `localStorage` des Browsers, übersteht also Neuladen und Neustart, und
 * gehört dem Namen, unter dem geschrieben wurde (der Server prüft ihn).
 *
 * Nur ETB-Text, Von, An und Weg: keine Patientendaten (Spezifikation 20,
 * Entscheidung 24). Abmelden leert sie ({@link clearOfflineQueue}).
 */
export interface QueuedEntry {
  /** Das ETB, in das der Eintrag gehört: Rahmeneinsatz oder Einsatz. */
  journalId: string;
  content: EntryContent;
  device: DeviceEntryInput & { recordedAt: string };
  /** Hat der Server den Eintrag abgewiesen, seine Meldung; er wartet dann nicht mehr. */
  error?: string;
}

const STORAGE_KEY = "einsatz:etb-warteschlange";
const listeners = new Set<() => void>();
let snapshot: QueuedEntry[] | null = null;

function read(): QueuedEntry[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "[]",
    );
    return Array.isArray(parsed) ? (parsed as QueuedEntry[]) : [];
  } catch {
    return [];
  }
}

function write(entries: QueuedEntry[]): void {
  try {
    if (entries.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Speicher voll oder gesperrt: Der Eintrag bleibt nur bis zum Neuladen.
  }
  snapshot = entries;
  for (const listener of listeners) listener();
}

/** Alle Einträge der Warteschlange, älteste zuerst; stabil, bis sie sich ändert. */
export function queuedEntries(): QueuedEntry[] {
  snapshot ??= read();
  return snapshot;
}

const EMPTY: QueuedEntry[] = [];
/** Für `useSyncExternalStore` auf dem Server: dort wartet nichts. */
export const noQueuedEntries = (): QueuedEntry[] => EMPTY;

/** Meldet jede Änderung, auch aus einem anderen Fenster desselben Browsers. */
export function subscribeQueue(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    snapshot = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function enqueue(entry: QueuedEntry): void {
  write([...read(), entry]);
}

/** Nimmt einen Eintrag aus der Warteschlange (angenommen oder verworfen). */
export function dequeue(deviceId: string): void {
  write(read().filter((e) => e.device.id !== deviceId));
}

function reject(deviceId: string, error: string): void {
  write(read().map((e) => (e.device.id === deviceId ? { ...e, error } : e)));
}

/** Leert die Warteschlange ganz: beim Abmelden. */
export function clearOfflineQueue(): void {
  write([]);
}

const syncing = new Set<string>();

/**
 * Schickt die wartenden Einträge eines ETB der Reihe nach an den Server.
 * Fehlt die Verbindung noch (der Aufruf wirft), hört sie auf und versucht es
 * später wieder; weist der Server einen Eintrag ab, bleibt er mit der Meldung
 * sichtbar stehen, und die übrigen gehen weiter. Ein zweiter Versand eines
 * schon angekommenen Eintrags verdoppelt nichts: der Server erkennt ihn an
 * seiner Kennung. Liefert, wie viele angekommen sind.
 */
export async function syncQueue(
  journalId: string,
  send: (
    content: EntryContent,
    device: DeviceEntryInput,
  ) => Promise<ActionResult>,
): Promise<number> {
  if (syncing.has(journalId)) return 0;
  syncing.add(journalId);
  let sent = 0;
  try {
    for (const entry of read()) {
      if (entry.journalId !== journalId || entry.error !== undefined) continue;
      let result: ActionResult;
      try {
        result = await send(entry.content, entry.device);
      } catch {
        break;
      }
      if (result.error) reject(entry.device.id, result.error);
      else {
        dequeue(entry.device.id);
        sent++;
      }
    }
  } finally {
    syncing.delete(journalId);
  }
  return sent;
}
