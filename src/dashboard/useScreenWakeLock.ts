"use client";

import { useEffect } from "react";

/** Der Teil der Screen Wake Lock API, den das Dashboard braucht. */
interface WakeLockLike {
  request(type: "screen"): Promise<{ release(): Promise<void> }>;
}

/**
 * Hält den Bildschirm an, solange das Dashboard offen ist (Spezifikation 23,
 * Entscheidung 7). Der Browser gibt die Sperre frei, sobald die Seite
 * verdeckt ist; wird sie wieder sichtbar, fordert der Hook sie neu an. Ohne
 * Unterstützung (oder abgelehnt) bleibt alles, wie das Gerät es einstellt.
 */
export function useScreenWakeLock(
  wakeLock: WakeLockLike | undefined = typeof navigator === "undefined"
    ? undefined
    : (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock,
): void {
  useEffect(() => {
    if (!wakeLock) return;
    let active = true;
    let sentinel: { release(): Promise<void> } | null = null;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock
        .request("screen")
        .then((lock) => {
          if (active) sentinel = lock;
          else void lock.release().catch(() => {});
        })
        .catch(() => {});
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", acquire);
      void sentinel?.release().catch(() => {});
    };
  }, [wakeLock]);
}
