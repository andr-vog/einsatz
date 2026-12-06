"use client";

import { useEffect, useRef, useState } from "react";
import type { Track } from "@/tracks/track";

/** Höchstens so oft holt die Karte die Spuren neu, auch wenn sich mehr bewegt. */
export const TRACKS_REFRESH_MS = 30_000;

const NONE: Track[] = [];

type Fetch = (url: string) => Promise<Pick<Response, "ok" | "json">>;

/**
 * Die Fahrzeugspuren eines Rahmeneinsatzes, solange `shown`. Holt sie beim
 * Einschalten und wieder, wenn sich `change` ändert (die Lage hat sich
 * bewegt), aber höchstens alle 30 Sekunden. Ein Fehler lässt die letzten
 * Spuren stehen.
 */
export function useTracks(
  frameOperationId: string,
  shown: boolean,
  change: unknown,
  // Nicht `fetch` selbst: Über die Ref aufgerufen, fehlte ihm `window` als `this`.
  fetcher: Fetch = (url) => fetch(url),
): Track[] {
  const [tracks, setTracks] = useState<Track[]>(NONE);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  // Ob sich seit dem letzten Holen etwas geändert hat. `change` wechselt oft
  // (jede Position, jedes Neuzeichnen); es soll nur vormerken, nicht holen.
  const changed = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `change` merkt nur vor.
  useEffect(() => {
    changed.current = true;
  }, [change]);

  useEffect(() => {
    if (!shown) return;
    let cancelled = false;
    const load = async () => {
      changed.current = false;
      try {
        const response = await fetcherRef.current(
          `/rahmeneinsaetze/${frameOperationId}/spuren`,
        );
        if (!response.ok || cancelled) return;
        const raw = (await response.json()) as Track[];
        if (cancelled) return;
        setTracks(
          raw.map((track) => ({
            ...track,
            points: track.points.map((p) => ({ ...p, at: new Date(p.at) })),
          })),
        );
      } catch {
        // Netz weg: die letzten Spuren bleiben stehen.
      }
    };
    void load();
    const timer = setInterval(() => {
      if (changed.current) void load();
    }, TRACKS_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [frameOperationId, shown]);

  return shown ? tracks : NONE;
}
