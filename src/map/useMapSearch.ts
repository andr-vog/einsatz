"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoHit } from "@/server/geocoder/geocoder";
import {
  formatDecimalDegrees,
  looksLikeWhat3Words,
  parseCoordinates,
} from "./coordinates";
import {
  SERVER_UNREACHABLE,
  WHAT3WORDS_NOT_CONFIGURED,
  type What3WordsResult,
} from "./location-services";
import {
  addressResultKey,
  type ObjectResult,
  type SearchableSymbol,
  searchFrameOperationObjects,
  shouldGeocode,
} from "./search";
import type { LatLng } from "./view";

export interface MapSearch {
  query: string;
  /** Emptying the query also removes the Suchtreffer. */
  setQuery: (query: string) => void;
  objectResults: ObjectResult[];
  addressResults: GeoHit[];
  /** The typed coordinate, found without any service; labelled in Dezimalgrad. */
  coordinateResult: GeoHit | null;
  /** The query looks like a What3Words address; otherwise null. */
  what3words: What3WordsSearch | null;
  /** The chosen address or coordinate, marked on the map until the search is emptied. */
  searchHit: LatLng | null;
  /** Marks the address or coordinate as Suchtreffer and jumps there. */
  chooseAddress: (hit: GeoHit) => void;
  /** Removes the Suchtreffer and jumps to the Einsatzobjekt. */
  chooseObject: (result: ObjectResult) => void;
}

/** A What3Words address in the query, resolved only on request. */
export interface What3WordsSearch {
  /** Why the words cannot be resolved here, or null if they can. */
  unavailable: string | null;
  busy: boolean;
  /** The resolved square as Suchtreffer „What3Words“. */
  hit: GeoHit | null;
  /** What the service answered instead of a square. */
  hint: string | null;
  /** Asks the service, once per press. */
  resolve: () => Promise<void>;
}

/** What an Ansichtslink answers to three words. */
const WHAT3WORDS_NOT_IN_VIEW_LINK = "What3Words gibt es im Ansichtslink nicht.";

/**
 * Karten-Suche: lokale Objektsuche über die Bezeichnung (sofort), Koordinaten
 * ohne Netzanfrage und debouncte Adress-Geocodierung über den übergebenen
 * `geocode`. Drei Wörter löst `resolveWhat3Words` erst auf Knopfdruck auf;
 * `null` heißt nicht eingerichtet, ohne (Ansichtslink) gibt es das nicht.
 * Von Führungsansicht und Ansichtslink geteilt.
 */
export function useMapSearch(
  symbols: SearchableSymbol[],
  geocode: (query: string) => Promise<GeoHit[]>,
  jumpTo: (lat: number, lng: number) => void,
  resolveWhat3Words?: ((words: string) => Promise<What3WordsResult>) | null,
): MapSearch {
  const [query, setQueryState] = useState("");
  const [w3wAnswer, setW3wAnswer] = useState<{
    query: string;
    result: What3WordsResult;
  } | null>(null);
  // Die Eingabe, deren drei Wörter gerade aufgelöst werden.
  const [w3wPending, setW3wPending] = useState<string | null>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  const [searchHit, setSearchHit] = useState<LatLng | null>(null);
  const [addressResults, setAddressResults] = useState<GeoHit[]>([]);

  // Adresssuche clientseitig debounced; Objektsuche läuft rein lokal.
  useEffect(() => {
    const q = query.trim();
    if (!shouldGeocode(q)) {
      setAddressResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      // Scheitert die Suche, gelten auch die Treffer der vorigen nicht mehr.
      const hits = await geocode(q).catch(() => []);
      if (active) setAddressResults(withoutDuplicates(hits));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, geocode]);

  const objectResults = searchFrameOperationObjects(query, symbols);
  const coordinate = parseCoordinates(query);
  const coordinateResult = coordinate && {
    label: formatDecimalDegrees(coordinate),
    ...coordinate,
  };

  const what3words: What3WordsSearch | null = looksLikeWhat3Words(query)
    ? what3wordsSearch()
    : null;

  function what3wordsSearch(): What3WordsSearch {
    const answer = w3wAnswer?.query === query ? w3wAnswer.result : null;
    return {
      unavailable:
        resolveWhat3Words === undefined
          ? WHAT3WORDS_NOT_IN_VIEW_LINK
          : resolveWhat3Words === null
            ? WHAT3WORDS_NOT_CONFIGURED
            : null,
      busy: w3wPending === query,
      hit:
        answer && !("error" in answer)
          ? {
              label: answer.nearestPlace
                ? `///${answer.words} (nahe ${answer.nearestPlace})`
                : `///${answer.words}`,
              lat: answer.lat,
              lng: answer.lng,
            }
          : null,
      hint: answer && "error" in answer ? answer.error : null,
      resolve: async () => {
        if (!resolveWhat3Words) return;
        const asked = query;
        setW3wPending(asked);
        let result: What3WordsResult;
        try {
          result = await resolveWhat3Words(asked.trim());
        } catch {
          result = { error: SERVER_UNREACHABLE };
        }
        setW3wPending((pending) => (pending === asked ? null : pending));
        // Eine Antwort auf eine ältere Eingabe gilt nicht mehr.
        if (queryRef.current === asked) setW3wAnswer({ query: asked, result });
      },
    };
  }

  const setQuery = (next: string) => {
    setQueryState(next);
    // Eine What3Words-Antwort gilt nur bis zur nächsten Eingabe.
    setW3wAnswer(null);
    if (next.trim() === "") setSearchHit(null);
  };
  const chooseAddress = (hit: GeoHit) => {
    setSearchHit({ lat: hit.lat, lng: hit.lng });
    jumpTo(hit.lat, hit.lng);
  };
  const chooseObject = (result: ObjectResult) => {
    setSearchHit(null);
    jumpTo(result.lat, result.lng);
  };

  return {
    query,
    setQuery,
    objectResults,
    addressResults,
    coordinateResult,
    what3words,
    searchHit,
    chooseAddress,
    chooseObject,
  };
}

/** The geocoder can return the same address twice; it is listed once. */
function withoutDuplicates(hits: GeoHit[]): GeoHit[] {
  const seen = new Set<string>();
  return hits.filter((hit) => {
    const key = addressResultKey(hit);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
