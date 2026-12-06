"use client";

import { useSyncExternalStore } from "react";

function subscribe(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/**
 * Ob der Browser eine Netzverbindung meldet (Offline-Modus). `true` heißt nur,
 * dass ein Netz da ist, nicht, dass der Server antwortet: Wer etwas schickt,
 * behandelt einen fehlgeschlagenen Aufruf trotzdem als offline.
 */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}
