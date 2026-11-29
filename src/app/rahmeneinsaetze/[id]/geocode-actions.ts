"use server";

import { requireFrameOperationRight } from "@/server/auth/current-user";
import { geocodeQuery } from "@/server/geocoder/geocode-service";
import type { GeoHit } from "@/server/geocoder/geocoder";

/**
 * Sucht eine Adresse; mit `near` (der Kartenmitte) bevorzugt nahe Treffer,
 * etwa für die Einsatzstelle eines Einsatzes.
 */
export async function geocodeAddressAction(
  frameOperationId: string,
  query: string,
  near?: { lat: number; lng: number },
): Promise<GeoHit[]> {
  await requireFrameOperationRight("einsätze-mitarbeiten", frameOperationId);
  return geocodeQuery(query, undefined, near);
}
