"use client";

import { useEffect, useRef, useState } from "react";
import {
  CHANNEL_NAME,
  openWindowLink,
  type PeerState,
  type WindowLink,
  type WindowMessage,
  type WindowRole,
} from "./window-link";

type Order = Exclude<WindowMessage, { kind: "alive" }>;

const NO_PEER: PeerState = { open: false, frameOperationId: null };

/**
 * Die Verbindung eines Fensters zum anderen Fenster desselben Rechners
 * ({@link openWindowLink}) als Hook. Ohne `BroadcastChannel` (alte Browser,
 * Tests ohne Kanal) bleibt das andere Fenster unbekannt und alles wie ohne
 * Kartenfenster.
 */
export function useWindowLink({
  role,
  frameOperationId,
  onMessage,
}: {
  role: WindowRole;
  frameOperationId: string;
  onMessage?: (message: Order) => void;
}): { peer: PeerState; send: (message: Order) => void } {
  const [peer, setPeer] = useState<PeerState>(NO_PEER);
  const link = useRef<WindowLink | null>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const opened = openWindowLink({
      role,
      frameOperationId,
      channel: new BroadcastChannel(CHANNEL_NAME),
      onMessage: (message) => handler.current?.(message),
      onPeerChange: setPeer,
    });
    link.current = opened;
    return () => {
      opened.close();
      link.current = null;
      setPeer(NO_PEER);
    };
  }, [role, frameOperationId]);

  return { peer, send: (message) => link.current?.send(message) };
}
