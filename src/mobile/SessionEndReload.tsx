"use client";

import { useEffect } from "react";

const reloadPage = () => window.location.reload();

/**
 * Lädt die Seite neu, sobald die Sitzung endet oder der Browser sie aus dem
 * Zurück-Cache holt: Der Server schickt dann zur Anmeldung, und nichts von
 * der Lage bleibt auf dem Bildschirm (Spezifikation 05).
 */
export function SessionEndReload({
  endsAt,
  reload = reloadPage,
}: {
  endsAt: Date | null;
  reload?: () => void;
}) {
  const end = endsAt?.getTime() ?? null;
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    window.addEventListener("pageshow", onPageShow);
    const timer =
      end === null
        ? undefined
        : setTimeout(reload, Math.max(0, end - Date.now()) + 1000);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      clearTimeout(timer);
    };
  }, [end, reload]);
  return null;
}
