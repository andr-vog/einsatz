"use client";

import { useEffect, useState } from "react";
import type { WindowRole } from "./window-link";

const key = (role: WindowRole, frameOperationId: string) =>
  `einsatz:kartenschloss:${role}:${frameOperationId}`;

/**
 * Das Schloss einer Karte (Spezifikation 17): gesperrt springt sie nicht von
 * sich aus, weder zum eigenen neuen Einsatz noch zur Auswahl im Hauptfenster.
 * Gilt je Fenster und Rahmeneinsatz und übersteht ein Neuladen (localStorage,
 * nur als Bequemlichkeit; ohne Speicher gilt es bis zum Neuladen).
 */
export function useMapLock(role: WindowRole, frameOperationId: string) {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    try {
      setLocked(localStorage.getItem(key(role, frameOperationId)) === "1");
    } catch {
      setLocked(false);
    }
  }, [role, frameOperationId]);
  const toggle = () =>
    setLocked((was) => {
      const now = !was;
      try {
        if (now) localStorage.setItem(key(role, frameOperationId), "1");
        else localStorage.removeItem(key(role, frameOperationId));
      } catch {
        // ohne Speicher gilt das Schloss nur bis zum Neuladen
      }
      return now;
    });
  return { locked, toggle };
}
