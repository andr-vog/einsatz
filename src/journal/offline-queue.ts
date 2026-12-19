import type { ActionResult } from "@/app/action-result";
import type { DeviceEntryInput } from "./device-entry";
import { type EntryContent, formatEntryRoute } from "./entry-route";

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
  /** Das ETB, in dem der Eintrag wartend angezeigt wird: Rahmeneinsatz oder Einsatz. */
  journalId: string;
  /**
   * Wohin der Eintrag geht, fest ab der Erfassung: Wird ein Einzeleinsatz
   * inzwischen zum Rahmeneinsatz erweitert, bleibt er trotzdem im ETB des
   * Einsatzes. Fehlt bei Einträgen aus älteren Fassungen: dann das ETB des
   * Rahmeneinsatzes `journalId`.
   */
  target?: JournalTarget;
  content: EntryContent;
  device: DeviceEntryInput & { recordedAt: string };
  /** Hat der Server den Eintrag abgewiesen, seine Meldung; er wartet dann nicht mehr. */
  error?: string;
}

/** Das ETB, in das ein Eintrag geht. */
export interface JournalTarget {
  kind: "rahmeneinsatz" | "einsatz";
  id: string;
}

/** Wohin ein wartender Eintrag geht. */
export function targetOf(entry: QueuedEntry): JournalTarget {
  return entry.target ?? { kind: "rahmeneinsatz", id: entry.journalId };
}

export const QUEUE_STORAGE_FAILED =
  "Der Eintrag ließ sich weder senden noch auf diesem Gerät speichern. Der Text bleibt im Feld; bitte auf Papier sichern.";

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

/**
 * Speichert die Warteschlange. Scheitert das (Speicher voll oder gesperrt),
 * wirft es und lässt alles, wie es war: Ein Eintrag gilt erst als
 * zwischengespeichert, wenn er wirklich im Speicher steht.
 */
function write(entries: QueuedEntry[]): void {
  try {
    if (entries.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    throw new Error(QUEUE_STORAGE_FAILED);
  }
  snapshot = entries;
  for (const listener of listeners) listener();
}

/**
 * Für Änderungen, die nichts verlieren, wenn sie scheitern: Bleibt ein
 * angekommener Eintrag stehen, geht er noch einmal, und der Server erkennt
 * ihn an seiner Kennung.
 */
function tryWrite(entries: QueuedEntry[]): void {
  try {
    write(entries);
  } catch {
    // bleibt, wie es war
  }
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

/** Legt einen Eintrag ab; wirft mit {@link QUEUE_STORAGE_FAILED}, wenn das nicht geht. */
export function enqueue(entry: QueuedEntry): void {
  write([...read(), entry]);
}

/** Nimmt einen Eintrag aus der Warteschlange (angenommen oder verworfen). */
export function dequeue(deviceId: string): void {
  tryWrite(read().filter((e) => e.device.id !== deviceId));
}

function reject(deviceId: string, error: string): void {
  tryWrite(read().map((e) => (e.device.id === deviceId ? { ...e, error } : e)));
}

/** Leert die Warteschlange ganz: beim Abmelden. */
export function clearOfflineQueue(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // gesperrt: dann stand dort auch nichts
  }
  snapshot = [];
  for (const listener of listeners) listener();
}

let syncing = false;

/**
 * Schickt die wartenden Einträge der Reihe nach an den Server, gleich aus
 * welchem ETB, jeden an sein Ziel; nur die unter dem angemeldeten Namen
 * geschriebenen (der Server nimmt keine anderen an), die übrigen warten, bis
 * ihr Name angemeldet ist. Fehlt die Verbindung noch (der Aufruf wirft), hört
 * sie auf und versucht es später wieder; weist der Server einen Eintrag ab,
 * bleibt er mit der Meldung sichtbar stehen, und die übrigen gehen weiter. Ein
 * zweiter Versand eines schon angekommenen Eintrags verdoppelt nichts: der
 * Server erkennt ihn an seiner Kennung. Liefert, wie viele angekommen sind.
 */
export async function syncQueue(
  author: string,
  send: (
    entry: QueuedEntry & { target: JournalTarget },
  ) => Promise<ActionResult>,
): Promise<number> {
  if (syncing) return 0;
  syncing = true;
  let sent = 0;
  try {
    for (const entry of read()) {
      if (entry.device.author !== author || entry.error !== undefined) continue;
      let result: ActionResult;
      try {
        result = await send({ ...entry, target: targetOf(entry) });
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
    syncing = false;
  }
  return sent;
}

const berlinTime = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));

/**
 * Die Einträge als Text, je Eintrag Kopfzeile (Erfassungszeit, Name, Von/An,
 * Weg) und Text: zum Kopieren, wenn sie sonst nirgends hinkommen.
 */
export function queueAsText(entries: readonly QueuedEntry[]): string {
  return entries
    .map((entry) => {
      const route = formatEntryRoute(entry.content);
      const head = [
        berlinTime(entry.device.recordedAt),
        entry.device.author,
        route &&
          [route.parties, route.channel && `(${route.channel})`]
            .filter(Boolean)
            .join(" "),
      ]
        .filter(Boolean)
        .join(" · ");
      return `${head}\n${entry.content.text}`;
    })
    .join("\n\n");
}
