import { STALE_TICK_MS } from "@/map/staleness";
import type { Db } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import {
  applyTraccarPositions,
  markStaleTrackers,
  type TraccarPosition,
} from "./traccar-assignments";
import { createTraccarClient, type TraccarClient } from "./traccar-client";
import { traccarConfig } from "./traccar-config";
import { startTraccarFeed, type TraccarFeed } from "./traccar-feed";

interface TraccarRuntime {
  client: TraccarClient;
  feed: TraccarFeed;
  staleTimer: ReturnType<typeof setInterval>;
}

/**
 * An globalThis gepinnt wie der Event-Bus: Im Next-Dev-Modus werden
 * Server-Module mehrfach ausgewertet, es soll aber nur eine Verbindung zu
 * Traccar geben, und Actions sollen dieselbe sehen.
 */
const globalForTraccar = globalThis as unknown as {
  __einsatzTraccar?: TraccarRuntime;
};

/** Die laufende Traccar-Anbindung; ohne Konfiguration `null`. */
export function traccar(): TraccarRuntime | null {
  return globalForTraccar.__einsatzTraccar ?? null;
}

export const socketUrlOf = (url: string) =>
  `${url.replace(/^http/, "ws")}/api/socket`;

/** Übernimmt Positionen und meldet jeden Rahmeneinsatz, in dem sich etwas bewegt hat. */
export async function publishTraccarPositions(
  db: Db,
  positions: TraccarPosition[],
): Promise<void> {
  for (const frameOperationId of await applyTraccarPositions(db, positions)) {
    publishFrameOperationChanged(frameOperationId);
  }
}

/** Hält veraltete Tracker fest und meldet jeden betroffenen Rahmeneinsatz. */
export async function publishStaleTrackers(
  db: Db,
  now: Date = new Date(),
): Promise<void> {
  for (const frameOperationId of await markStaleTrackers(db, now)) {
    publishFrameOperationChanged(frameOperationId);
  }
}

/**
 * Was an der Traccar-Konfiguration nicht stimmt, für den Hinweis an Admins;
 * ohne oder mit vollständiger Konfiguration `null`.
 */
export function traccarConfigProblem(): string | null {
  try {
    traccarConfig();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Was Admins über Traccar wissen müssen: eine fehlerhafte Konfiguration oder
 * dass der laufende Traccar nicht erreichbar ist; sonst `null`.
 */
export function traccarProblem(): string | null {
  const configProblem = traccarConfigProblem();
  if (configProblem) {
    return `Traccar ist falsch eingerichtet und bleibt aus: ${configProblem}`;
  }
  const feedProblem = traccar()?.feed.problem();
  return feedProblem
    ? `Traccar ist nicht erreichbar, es kommen keine Positionen an: ${feedProblem}`
    : null;
}

/**
 * Startet die Anbindung, sofern konfiguriert und noch nicht gestartet. Eine
 * fehlerhafte Konfiguration hält den Server nicht an: Traccar bleibt dann aus,
 * und das Log sagt deutlich, warum.
 */
export function startTraccar(): void {
  if (globalForTraccar.__einsatzTraccar) return;
  const problem = traccarConfigProblem();
  if (problem) {
    console.warn(`Traccar bleibt aus: ${problem}`);
    return;
  }
  const config = traccarConfig();
  if (!config) return;
  const client = createTraccarClient(config);
  const feed = startTraccarFeed({
    client,
    socketUrl: socketUrlOf(config.url),
    // Node kennt Header für den Handshake; die DOM-Typen nicht.
    openSocket: (url, cookie) =>
      new WebSocket(url, { headers: { cookie } } as unknown as string[]),
    onPositions: (positions) => publishTraccarPositions(getDb(), positions),
    log: (message, error) =>
      error === undefined
        ? console.warn(message)
        : console.error(message, error),
  });
  const staleTimer = setInterval(() => {
    publishStaleTrackers(getDb()).catch((error) =>
      console.error("Veraltete Tracker nicht geprüft:", error),
    );
  }, STALE_TICK_MS);
  globalForTraccar.__einsatzTraccar = { client, feed, staleTimer };
}

export function stopTraccar(): void {
  clearInterval(globalForTraccar.__einsatzTraccar?.staleTimer);
  globalForTraccar.__einsatzTraccar?.feed.stop();
  globalForTraccar.__einsatzTraccar = undefined;
}
