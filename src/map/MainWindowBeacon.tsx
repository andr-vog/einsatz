"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { CHANNEL_NAME, openWindowLink } from "./window-link";

const FRAME_OPERATION_PAGE = /^\/rahmeneinsaetze\/([0-9a-f-]{36})(?:\/|$)/i;

/**
 * Seiten, die kein Hauptfenster sind: das Kartenfenster, das
 * Dashboard-Fenster (Spezifikation 23) und Ansichtslinks.
 */
export function isMainWindowPage(pathname: string): boolean {
  return !(
    pathname === "/karte" ||
    pathname === "/dashboard" ||
    /^\/rahmeneinsaetze\/[^/]+\/(?:karte|dashboard)(?:\/|$)/.test(pathname) ||
    pathname.startsWith("/view")
  );
}

/** Der Rahmeneinsatz, den eine Seite zeigt, sonst "". */
export function frameOperationOfPath(pathname: string): string {
  return FRAME_OPERATION_PAGE.exec(pathname)?.[1] ?? "";
}

/**
 * Das Lebenszeichen des Hauptfensters auf jeder Seite der App, nicht nur in
 * der Lageansicht (Spezifikation 17): Solange dieses Fenster offen ist, bleibt
 * ein Kartenfenster desselben Rechners offen, auch wenn das Hauptfenster
 * gerade die Übersicht zeigt. Schließt das Hauptfenster, schließt sich das
 * Kartenfenster mit.
 */
export function MainWindowBeacon() {
  const pathname = usePathname() ?? "/";
  const main = isMainWindowPage(pathname);
  const frameOperationId = frameOperationOfPath(pathname);
  useEffect(() => {
    if (!main || typeof BroadcastChannel === "undefined") return;
    const link = openWindowLink({
      role: "main",
      frameOperationId,
      channel: new BroadcastChannel(CHANNEL_NAME),
    });
    return () => link.close();
  }, [main, frameOperationId]);
  return null;
}
