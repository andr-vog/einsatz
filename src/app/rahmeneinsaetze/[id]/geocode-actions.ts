"use server";

import { requireFrameOperationRight } from "@/server/auth/current-user";
import { geocodeQuery } from "@/server/geocoder/geocode-service";
import type { GeoHit } from "@/server/geocoder/geocoder";

export async function geocodeAddressAction(
  frameOperationId: string,
  query: string,
): Promise<GeoHit[]> {
  await requireFrameOperationRight("einsätze-mitarbeiten", frameOperationId);
  return geocodeQuery(query);
}
