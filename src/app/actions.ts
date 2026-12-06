"use server";

import type {
  NearestAddressResult,
  What3WordsResult,
} from "@/map/location-services";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  geocodeQuery,
  nearestAddress,
} from "@/server/geocoder/geocode-service";
import type { GeoHit } from "@/server/geocoder/geocoder";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import {
  positionOf,
  type What3WordsAnswer,
  wordsAt,
} from "@/server/what3words/what3words-service";

// Suche und Standortanzeige der Lagekarte ohne Rahmeneinsatz (Startseite),
// für jede Rolle der vollen Anwendung, jeweils mit den Limits der
// angemeldeten Nutzer. Ansichtslinks haben keinen Weg hierher.

/**
 * Sucht eine Adresse; Treffer nahe dem Standardausschnitt der Organisation
 * kommen zuerst.
 */
export async function geocodeAddressAction(query: string): Promise<GeoHit[]> {
  await requireUser();
  const point = await readOrganizationDefaultView(getDb());
  return geocodeQuery(
    query,
    undefined,
    point ? { lat: point.lat, lng: point.lng } : undefined,
  );
}

/** Die drei Wörter eines Punkts. */
export async function what3wordsAtAction(position: {
  lat: number;
  lng: number;
}): Promise<What3WordsResult> {
  await requireUser();
  return forBrowser(await wordsAt(position));
}

/** Der Punkt zu drei Wörtern. */
export async function what3wordsPositionAction(
  words: string,
): Promise<What3WordsResult> {
  await requireUser();
  return forBrowser(await positionOf(words));
}

/** Die nächste Adresse eines Punkts (Rückwärtssuche). */
export async function nearestAddressAction(position: {
  lat: number;
  lng: number;
}): Promise<NearestAddressResult> {
  await requireUser();
  const answer = await nearestAddress(position);
  return "address" in answer ? answer.address : answer;
}

function forBrowser(answer: What3WordsAnswer): What3WordsResult {
  if ("error" in answer) return answer;
  const { words, nearestPlace, lat, lng } = answer.square;
  return { words, nearestPlace, lat, lng };
}
