import { forViewLink, withClosedIncidents } from "@/incidents/incident";
import type {
  ReadOnlySituationMapData,
  TokenBasePath,
} from "@/map/ReadOnlySituationMap";
import { mapTileConfig } from "@/map/tiles";
import { listAreas } from "@/server/areas/areas";
import type { Db } from "@/server/db/db";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { GEOCODER_ATTRIBUTION } from "@/server/geocoder/photon";
import { listImageOverlays } from "@/server/image-overlays/image-overlays";
import { overlayCacheToken } from "@/server/image-overlays/image-storage";
import { listSymbolIncidents } from "@/server/incidents/incidents";
import { listKmlOverlays } from "@/server/kml/kml-overlays";
import { listMapSymbols } from "@/server/mapsymbols/map-symbols";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { listSymbolVehicles } from "@/server/vehicles/frame-operation-vehicles";

/**
 * Lädt die Lage eines Rahmeneinsatzes für eine nur lesende Kartenansicht
 * (Ansichtslink, Mobilansicht). Ausgeblendete KML-Ebenen und Bild-Overlays bekommt der Browser
 * dort gar nicht erst. Bild-Overlays werden über die token-gebundene Route
 * `${basePath}/${token}` ausgeliefert. Null, wenn es den Rahmeneinsatz nicht (mehr) gibt.
 */
export async function loadReadOnlySituationMap(
  db: Db,
  frameOperationId: string,
  basePath: TokenBasePath,
  token: string,
): Promise<ReadOnlySituationMapData | null> {
  const frameOperation = await getFrameOperation(db, frameOperationId);
  if (!frameOperation) return null;

  const vehicles = await listSymbolVehicles(db, frameOperation.id);
  const incidents = await listSymbolIncidents(db, frameOperation.id);
  // Abgeschlossene Einsatzstellen verschwinden, offene zeigen nur „E 3“:
  // Bezeichnung und Fahrzeuge eines Einsatzes erreichen den Browser nicht.
  const symbols = withClosedIncidents(
    (await listMapSymbols(db, frameOperation.id)).map((s) => ({
      id: s.id,
      lat: s.lat,
      lng: s.lng,
      composition: s.composition,
      positionSource: s.positionSource,
      reportedAt: s.reportedAt,
      vehicle: vehicles.get(s.id) ?? null,
      incident: incidents.get(s.id) ?? null,
    })),
    false,
  ).map((s) => ({ ...s, incident: forViewLink(s.incident) }));
  const areas = (await listAreas(db, frameOperation.id)).map((a) => ({
    id: a.id,
    geometry: a.geometry,
    color: a.color,
    opacity: a.opacity,
    label: a.label,
  }));
  const kmlOverlays = (await listKmlOverlays(db, frameOperation.id))
    .filter((o) => o.visible)
    .map((o) => ({
      id: o.id,
      content: o.content,
      visible: o.visible,
    }));
  const imageOverlays = (await listImageOverlays(db, frameOperation.id))
    .filter((o) => o.visible)
    .map((o) => ({
      id: o.id,
      imageUrl: `${basePath}/${token}/overlays/${o.id}?v=${overlayCacheToken(o.filePath)}`,
      placement: o.placement,
      aspect: o.widthPx / o.heightPx,
      visible: o.visible,
    }));
  const { tileUrl, attribution } = mapTileConfig(`${basePath}/${token}`);

  return {
    token,
    frameOperationId: frameOperation.id,
    frameOperationDefaultView: frameOperation.defaultView,
    organizationDefaultView: await readOrganizationDefaultView(db),
    tileUrl,
    attribution,
    symbols,
    areas,
    kmlOverlays,
    imageOverlays,
    geocoderAttribution: GEOCODER_ATTRIBUTION,
  };
}
