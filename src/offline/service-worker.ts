import { clearOfflineQueue, queuedEntries } from "@/journal/offline-queue";

/** Der Service Worker des Offline-Modus (`public/sw.js`). */
export const SERVICE_WORKER_URL = "/sw.js";
/**
 * Nur die Rahmeneinsätze: Mobilansicht (/m), Helfergeräte und
 * Patientenprotokoll (/patienten) liegen außerhalb und bleiben ohne Service
 * Worker (Spezifikationen 04, 05, 20). Kachelabrufe einer Lageansicht laufen
 * trotzdem über ihn, weil er die Seite steuert, die sie stellt.
 */
export const SERVICE_WORKER_SCOPE = "/rahmeneinsaetze/";

/**
 * Meldet den Service Worker an. Ohne Unterstützung (alter Browser, kein
 * HTTPS) läuft die App wie bisher, nur ohne Offline-Seiten.
 */
export async function registerServiceWorker(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
      scope: SERVICE_WORKER_SCOPE,
      updateViaCache: "none",
    });
  } catch {
    // Ohne Service Worker gibt es nur keine Offline-Seiten.
  }
}

/**
 * Löscht beim Abmelden alles, was der Offline-Modus auf dem Gerät hält:
 * wartende ETB-Einträge, abgelegte Lageansichten, Programmdateien und
 * Kacheln; danach ist der Service Worker abgemeldet.
 */
export async function clearOfflineData(): Promise<void> {
  clearOfflineQueue();
  if (typeof caches !== "undefined") {
    for (const name of await caches.keys()) {
      if (name.startsWith("einsatz-")) await caches.delete(name);
    }
  }
  if ("serviceWorker" in navigator) {
    for (const registration of await navigator.serviceWorker.getRegistrations())
      await registration.unregister();
  }
}

/**
 * Fragt vor dem Abmelden nach, wenn noch ETB-Einträge auf dem Gerät liegen:
 * Abmelden löscht sie. Ohne wartende Einträge fragt es nicht.
 */
export function confirmLogout(
  ask: (question: string) => boolean = (q) => window.confirm(q),
): boolean {
  const waiting = queuedEntries().length;
  if (waiting === 0) return true;
  return ask(
    `${
      waiting === 1
        ? "1 ETB-Eintrag wurde noch nicht übertragen und geht"
        : `${waiting} ETB-Einträge wurden noch nicht übertragen und gehen`
    } beim Abmelden verloren. Trotzdem abmelden?`,
  );
}
