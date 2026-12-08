"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Was sich ein Gerät für das Dashboard merkt (Spezifikation 23,
 * Entscheidungen 3 und 7): welches Dashboard es zeigt und den Zoom. Hell und
 * Dunkel gelten seit Spezifikation 25 für die ganze App (Mantines Farbschema).
 * Im `localStorage` des Browsers, nicht im Konto: Am Fernseher und am
 * ELW-Platz wechseln die Personen, der Bildschirm bleibt.
 */
export interface DeviceSettings {
  /** Das gezeigte Dashboard; null heißt „Standard“. */
  dashboardId: string | null;
  /** Zoom in Prozent, 100 bis 200. */
  zoom: number;
}

export const STORAGE_KEY = "einsatz:dashboard";
export const ZOOM_STEPS = [100, 125, 150, 175, 200] as const;

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  dashboardId: null,
  zoom: 100,
};

/** Liest die Einstellungen; Unbrauchbares fällt auf die Vorgabe zurück. */
export function readDeviceSettings(
  storage: Pick<Storage, "getItem"> | null = safeStorage(),
): DeviceSettings {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_DEVICE_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return DEFAULT_DEVICE_SETTINGS;
    }
    const p = parsed as Record<string, unknown>;
    return {
      dashboardId:
        typeof p.dashboardId === "string" && p.dashboardId.length <= 40
          ? p.dashboardId
          : null,
      zoom: (ZOOM_STEPS as readonly unknown[]).includes(p.zoom)
        ? (p.zoom as number)
        : DEFAULT_DEVICE_SETTINGS.zoom,
    };
  } catch {
    return DEFAULT_DEVICE_SETTINGS;
  }
}

export function writeDeviceSettings(
  settings: DeviceSettings,
  storage: Pick<Storage, "setItem"> | null = safeStorage(),
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Speicher nicht verfügbar (privater Modus): gilt nur bis zum Neuladen.
  }
}

/**
 * Ob das Gerät noch den alten Dunkel-Schalter des Dashboards gesetzt hat
 * (vor Spezifikation 25). Der Schalter wird dabei gelöscht, damit er nur
 * einmal in die Darstellung der App übernommen wird.
 */
export function takeLegacyDark(
  storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage(),
): boolean {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || !("dark" in parsed)) {
      return false;
    }
    const { dark, ...rest } = parsed as Record<string, unknown>;
    storage?.setItem(STORAGE_KEY, JSON.stringify(rest));
    return dark === true;
  } catch {
    return false;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Die Einstellungen als Zustand: beim ersten Zeichnen die Vorgabe (wie auf
 * dem Server), danach aus dem Speicher; jede Änderung wird gemerkt.
 */
export function useDeviceSettings(): [
  DeviceSettings,
  (change: Partial<DeviceSettings>) => void,
] {
  const [settings, setSettings] = useState(DEFAULT_DEVICE_SETTINGS);
  useEffect(() => setSettings(readDeviceSettings()), []);
  const change = useCallback((patch: Partial<DeviceSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      writeDeviceSettings(next);
      return next;
    });
  }, []);
  return [settings, change];
}
