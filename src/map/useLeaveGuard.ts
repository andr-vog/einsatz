"use client";

import { useEffect } from "react";

/**
 * Schützt das Hauptfenster vor versehentlichem Schließen oder Neuladen
 * (Spezifikation 17): Der Browser fragt dann „Seite verlassen?“. Den Text
 * bestimmt der Browser; er fragt nur, wenn im Fenster schon geklickt oder
 * getippt wurde. Navigation innerhalb der App ist davon nicht betroffen.
 */
export function useLeaveGuard(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Ältere Browser fragen nur mit gesetztem returnValue.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [enabled]);
}
