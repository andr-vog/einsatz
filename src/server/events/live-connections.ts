/**
 * Zählt offene Live-Verbindungen je Schlüssel (Nutzer, Ansichtslink). Wie der Event-Bus an globalThis gepinnt, damit alle Routen
 * desselben Prozesses dieselben Zähler sehen.
 */
const globalForLiveConnections = globalThis as unknown as {
  __einsatzLiveConnections?: Map<string, number>;
};
globalForLiveConnections.__einsatzLiveConnections ??= new Map<string, number>();
const openByKey = globalForLiveConnections.__einsatzLiveConnections;

/**
 * Belegt einen Platz für eine Live-Verbindung unter `key`, oder liefert null,
 * wenn dort schon `limit` offen sind. Die zurückgegebene Freigabe ist
 * idempotent.
 */
export function openLiveConnection(
  key: string,
  limit: number,
): (() => void) | null {
  const open = openByKey.get(key) ?? 0;
  if (open >= limit) return null;
  openByKey.set(key, open + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (openByKey.get(key) ?? 1) - 1;
    if (remaining === 0) openByKey.delete(key);
    else openByKey.set(key, remaining);
  };
}

const globalForEnders = globalThis as unknown as {
  __einsatzLiveConnectionEnders?: Map<string, Set<() => void>>;
};
globalForEnders.__einsatzLiveConnectionEnders ??= new Map();
const endersByKey = globalForEnders.__einsatzLiveConnectionEnders;

/**
 * Meldet eine offene Live-Verbindung unter `key` an, damit
 * {@link endLiveConnections} sie sofort beenden kann (etwa beim Widerruf
 * eines Ansichtslinks). Liefert die Abmeldung.
 */
export function onLiveConnectionsEnded(
  key: string,
  end: () => void,
): () => void {
  let enders = endersByKey.get(key);
  if (!enders) {
    enders = new Set();
    endersByKey.set(key, enders);
  }
  const set = enders;
  set.add(end);
  return () => {
    set.delete(end);
    if (set.size === 0) endersByKey.delete(key);
  };
}

/** Beendet sofort jede unter `key` angemeldete Live-Verbindung. */
export function endLiveConnections(key: string): void {
  for (const end of [...(endersByKey.get(key) ?? [])]) {
    try {
      end();
    } catch {
      // Eine kaputte Verbindung darf die übrigen nicht offen lassen.
    }
  }
}
