"use client";

import { useEffect, useRef, useState } from "react";

const RETRY_AFTER_REFUSAL_MS = 5_000;

export interface LiveConnection {
  connected: boolean;
  /** Die erste Verbindung steht noch nicht: „Live“ wäre noch nicht wahr. */
  connecting?: boolean;
}

/**
 * Abonniert den SSE-Strom eines Rahmeneinsatzes. Bei jedem Ereignis ruft es `onChanged`
 * (der Aufrufer lädt damit den vollen Zustand neu); ebenso, sobald die erste
 * Verbindung steht (was sich zwischen dem Laden der Seite und dem Öffnen
 * änderte, käme sonst erst mit der nächsten Änderung) und nach jedem
 * Verbindungsverlust und erneutem Öffnen (kein Event-Replay). Lehnt der
 * Server ab, versucht es alle 5 Sekunden erneut. Dünne EventSource-Grenze.
 */
export function useFrameOperationEvents(
  url: string,
  onChanged: () => void,
): LiveConnection {
  const [connected, setConnected] = useState(true);
  const [connecting, setConnecting] = useState(true);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    // Auch die erste Verbindung lädt neu: Die Seite ist älter als sie.
    let wasDisconnected = true;
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      source = new EventSource(url);
      source.onopen = () => {
        setConnected(true);
        setConnecting(false);
        if (wasDisconnected) {
          wasDisconnected = false;
          onChangedRef.current(); // nach der Lücke den vollen Zustand neu laden
        }
      };
      source.onmessage = () => onChangedRef.current();
      source.onerror = () => {
        wasDisconnected = true;
        setConnected(false);
        setConnecting(false);
        // Eine Ablehnung (403, 429, Umleitung) beendet EventSource endgültig;
        // sonst verbindet es selbst neu.
        if (source.readyState !== EventSource.CLOSED) return;
        source.close();
        retry = setTimeout(connect, RETRY_AFTER_REFUSAL_MS);
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [url]);

  return { connected, connecting };
}
