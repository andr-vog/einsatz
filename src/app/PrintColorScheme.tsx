"use client";

import { useEffect } from "react";

const ATTRIBUTE = "data-mantine-color-scheme";

/**
 * Gedruckt wird immer hell (Spezifikation 25): Vor dem Druck schaltet die
 * Seite auf das helle Schema, danach zurück auf das gewählte.
 */
export function PrintColorScheme() {
  useEffect(() => {
    const root = document.documentElement;
    let before: string | null = null;
    const toLight = () => {
      before = root.getAttribute(ATTRIBUTE);
      root.setAttribute(ATTRIBUTE, "light");
    };
    const restore = () => {
      if (before !== null) root.setAttribute(ATTRIBUTE, before);
      before = null;
    };
    window.addEventListener("beforeprint", toLight);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", toLight);
      window.removeEventListener("afterprint", restore);
    };
  }, []);
  return null;
}
