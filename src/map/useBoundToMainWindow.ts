"use client";

import { useEffect, useRef, useState } from "react";

/** Wie lange ein Kartenfenster ohne Hauptfenster wartet, bevor es das sagt. */
export const ALONE_AFTER_MS = 6_000;

/**
 * Das Kartenfenster steht nicht allein (Spezifikation 17): Schließt das
 * Hauptfenster desselben Rechners, schließt es sich mit. Das darf der Browser
 * nur bei einem Fenster, das die App selbst geöffnet hat (Knopf „Karte“); ein
 * anderes (Taskleiste, Lesezeichen) bleibt stehen und gilt als `alone`,
 * ebenso eines, das nach {@link ALONE_AFTER_MS} noch kein Hauptfenster gesehen
 * hat. `alone` deckt die Karte ab, bis wieder ein Hauptfenster da ist.
 */
export function useBoundToMainWindow(
  mainOpen: boolean,
  close: () => void = () => window.close(),
): { alone: boolean } {
  const seen = useRef(false);
  const [alone, setAlone] = useState(false);
  useEffect(() => {
    if (mainOpen) {
      seen.current = true;
      setAlone(false);
      return;
    }
    if (seen.current) {
      close();
      // Ist das Fenster noch da, durfte es sich nicht schließen.
      setAlone(true);
      return;
    }
    const timer = setTimeout(() => setAlone(true), ALONE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [mainOpen, close]);
  return { alone };
}
