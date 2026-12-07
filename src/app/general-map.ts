import type { GeneralMapViewProps } from "@/map/GeneralMapView";
import { mapTileUrl } from "@/map/tiles";
import { adminNotices } from "@/server/auth/admin-notices";
import { hasRight } from "@/server/auth/permissions";
import type { AuthenticatedUser } from "@/server/auth/users";
import type { Db } from "@/server/db/db";
import { GEOCODER_ATTRIBUTION } from "@/server/geocoder/photon";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { what3wordsClient } from "@/server/what3words/what3words-service";
import {
  geocodeAddressAction,
  nearestAddressAction,
  what3wordsAtAction,
  what3wordsPositionAction,
} from "./actions";
import {
  createSingleIncidentAction,
  locateSiteAction,
} from "./rahmeneinsaetze/actions";
import { listRunningFrameOperations } from "./running-frame-operations";

/**
 * Was die Lagekarte ohne Rahmeneinsatz braucht, auf der Startseite wie im
 * Kartenfenster: laufende Einsätze (Führungsassistenz nur die ihrer Einteilung), Ausschnitt,
 * Kacheln, Suche und Standortanzeige; „Einsatz anlegen“ nur für Admin und
 * Führung.
 */
export async function loadGeneralMap(
  db: Db,
  user: AuthenticatedUser,
): Promise<GeneralMapViewProps> {
  const notices = await adminNotices(db, user);
  return {
    running: await listRunningFrameOperations(db, user),
    organizationDefaultView: await readOrganizationDefaultView(db),
    tileUrl: mapTileUrl(),
    geocoderAttribution: GEOCODER_ATTRIBUTION,
    hasAdminNotices:
      !!notices &&
      (notices.locked.length > 0 ||
        notices.ownPasskeyMissing ||
        notices.setupLinksUsed.length > 0),
    onGeocode: geocodeAddressAction,
    locationServices: {
      what3words: what3wordsClient()
        ? { wordsAt: what3wordsAtAction, positionOf: what3wordsPositionAction }
        : null,
      nearestAddress: nearestAddressAction,
    },
    newIncident: hasRight(user.role, "einsätze-führen")
      ? { onCreate: createSingleIncidentAction, onLocate: locateSiteAction }
      : null,
  };
}
