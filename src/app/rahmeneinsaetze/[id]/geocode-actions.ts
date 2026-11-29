"use server";

import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { geocodeQuery } from "@/server/geocoder/geocode-service";
import type { GeoHit } from "@/server/geocoder/geocoder";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";

/**
 * Sucht eine Adresse; mit `near` (der Kartenmitte) bevorzugt nahe Treffer,
 * etwa für die Einsatzstelle eines Einsatzes. Ohne Kartenmitte dient der
 * Standardausschnitt der Organisation als dieser Punkt.
 */
export async function geocodeAddressAction(
  frameOperationId: string,
  query: string,
  near?: { lat: number; lng: number },
): Promise<GeoHit[]> {
  await requireFrameOperationRight("einsätze-mitarbeiten", frameOperationId);
  const point = near ?? (await readOrganizationDefaultView(getDb()));
  return geocodeQuery(
    query,
    undefined,
    point ? { lat: point.lat, lng: point.lng } : undefined,
  );
}
