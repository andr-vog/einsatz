"use client";

import { useEffect, useRef } from "react";
import { useOnline } from "@/app/useOnline";

/**
 * So alt darf eine frisch geöffnete Lageansicht höchstens sein. Ist sie
 * älter, kam sie nicht vom Server, sondern aus dem Offline-Speicher des
 * Service Workers (Spezifikation 21/27).
 */
export const STALE_PAGE_MS = 30_000;

/**
 * Lädt eine Lageansicht einmal neu, wenn sie beim Öffnen schon alt ist
 * (`loadedAt`, ISO-Zeit des Servers), sobald Netz da ist. Die Live-Verbindung
 * lädt nur bei Änderungen und nach einer Lücke; ohne das bliebe ein alter
 * Stand stehen, bis sich etwas ändert.
 */
export function useReloadStalePage(
  loadedAt: string | undefined,
  reload: () => void,
): void {
  const online = useOnline();
  const reloadedFor = useRef<string | null>(null);
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  });

  useEffect(() => {
    if (!online || !loadedAt || reloadedFor.current === loadedAt) return;
    if (Date.now() - new Date(loadedAt).getTime() <= STALE_PAGE_MS) return;
    reloadedFor.current = loadedAt;
    reloadRef.current();
  }, [online, loadedAt]);
}
