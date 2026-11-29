import type { PositionSource } from "@/server/mapsymbols/map-symbols";
import { isStale } from "./staleness";

/**
 * Der Live-Punkt am Funkrufnamen: grün (`live`) bei einer Traccar-Position
 * jünger als 3 Minuten, rot (`stale`) bei einer veralteten, grau (`none`)
 * ohne Tracker bzw. bei manueller Verortung.
 */
export type LiveState = "live" | "stale" | "none";

export function liveState(
  source: PositionSource,
  reportedAt: Date | null,
  now: number,
): LiveState {
  if (source !== "traccar" || !reportedAt) return "none";
  return isStale(source, reportedAt, now) ? "stale" : "live";
}

const TEXT: Record<LiveState, string> = {
  live: "Position aktuell",
  stale: "Position veraltet",
  none: "ohne Ortung",
};

export const liveStateText = (state: LiveState): string => TEXT[state];
