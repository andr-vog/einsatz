"use client";

import { useEffect } from "react";
import { clearOfflineData } from "./service-worker";

/** Löscht beim Erscheinen alle Offline-Daten des Geräts: nach dem Abmelden. */
export function ClearOfflineData() {
  useEffect(() => {
    void clearOfflineData();
  }, []);
  return null;
}
