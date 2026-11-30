type Listener = () => void;

/**
 * Prozessinterner Event-Bus je Rahmeneinsatz. In v1 läuft eine Container-Instanz,
 * daher genügt ein In-Process-Pub/Sub ohne externen Broker. Signalisiert nur
 * „Rahmeneinsatz X hat sich geändert"; der Client lädt daraufhin den vollen Zustand.
 *
 * An globalThis gepinnt: im Next-Dev-Modus werden Server-Module teils mehrfach
 * evaluiert (getrennte Bundles je Route/Server-Action). Ohne gemeinsame Registry
 * landen Publisher (Mutation) und Abonnent (z. B. die Geräte-SSE-Route) auf
 * verschiedenen Maps, sodass Ereignisse Abonnenten anderer Routen nicht
 * erreichen. In Produktion (eine Instanz) ist es ohnehin ein Singleton.
 */
const globalForEvents = globalThis as unknown as {
  __einsatzFrameOperationListeners?: Map<string, Set<Listener>>;
  __einsatzFrameOperationWindows?: Map<string, CoalescingWindow>;
};
globalForEvents.__einsatzFrameOperationListeners ??= new Map<
  string,
  Set<Listener>
>();
globalForEvents.__einsatzFrameOperationWindows ??= new Map<
  string,
  CoalescingWindow
>();
const listenersByFrameOperation =
  globalForEvents.__einsatzFrameOperationListeners;
const windowsByFrameOperation = globalForEvents.__einsatzFrameOperationWindows;

/**
 * Mindestabstand zweier Benachrichtigungen desselben Rahmeneinsatzes. Über 500 ms,
 * damit keine Sekunde drei davon enthält; unter 1 s, damit die letzte Änderung
 * samt Neuladen des Clients binnen einer Sekunde ankommt.
 */
const COALESCE_MS = 600;

type CoalescingWindow = { pending: boolean };

export function subscribeFrameOperation(
  frameOperationId: string,
  listener: Listener,
): () => void {
  let listeners = listenersByFrameOperation.get(frameOperationId);
  if (!listeners) {
    listeners = new Set();
    listenersByFrameOperation.set(frameOperationId, listeners);
  }
  const set = listeners;
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listenersByFrameOperation.delete(frameOperationId);
  };
}

/**
 * Meldet „Rahmeneinsatz X hat sich geändert". Ein ruhender Rahmeneinsatz benachrichtigt
 * sofort und öffnet ein Fenster von {@link COALESCE_MS}; Änderungen darin werden
 * gesammelt und zum Fensterende einmal gemeldet, das wieder ein Fenster öffnet.
 */
export function publishFrameOperationChanged(frameOperationId: string): void {
  const coalescing = windowsByFrameOperation.get(frameOperationId);
  if (coalescing) {
    coalescing.pending = true;
    return;
  }
  const listeners = listenersByFrameOperation.get(frameOperationId);
  if (!listeners) return;
  notifyAll(listeners);
  openWindow(frameOperationId);
}

/**
 * Meldet „hat sich geändert“ an jeden Rahmeneinsatz, der gerade Abonnenten hat:
 * für Änderungen außerhalb eines Rahmeneinsatzes, die alle offenen Lageansichten
 * betreffen, etwa an den Stammdaten (ein neues Fahrzeug soll ohne Neuladen in
 * „Fahrzeug einsetzen“ stehen). Wie {@link publishFrameOperationChanged} je
 * Rahmeneinsatz gesammelt.
 */
export function publishAllFrameOperationsChanged(): void {
  for (const frameOperationId of [...listenersByFrameOperation.keys()]) {
    publishFrameOperationChanged(frameOperationId);
  }
}

function openWindow(frameOperationId: string): void {
  const coalescing: CoalescingWindow = { pending: false };
  windowsByFrameOperation.set(frameOperationId, coalescing);
  setTimeout(() => {
    windowsByFrameOperation.delete(frameOperationId);
    if (coalescing.pending) publishFrameOperationChanged(frameOperationId);
  }, COALESCE_MS);
}

function notifyAll(listeners: Set<Listener>): void {
  listeners.forEach((listener) => {
    // Ein kaputter Abonnent (z. B. geschlossener Stream) darf weder die übrigen
    // Abonnenten noch die auslösende Mutation scheitern lassen.
    try {
      listener();
    } catch {
      // ignorieren; der Stream räumt sich beim nächsten cancel selbst ab
    }
  });
}
