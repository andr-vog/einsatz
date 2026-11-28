"use server";

import { requireOperationRight } from "@/server/auth/current-user";
import { geocodeQuery } from "@/server/geocoder/geocode-service";
import type { GeoHit } from "@/server/geocoder/geocoder";

export async function geocodeAddressAction(
  operationId: string,
  query: string,
): Promise<GeoHit[]> {
  await requireOperationRight("einsätze-mitarbeiten", operationId);
  return geocodeQuery(query);
}
