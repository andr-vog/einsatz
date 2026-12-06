import { GeneralMapView } from "@/map/GeneralMapView";
import { mapTileUrl } from "@/map/tiles";
import { adminNotices } from "@/server/auth/admin-notices";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { GEOCODER_ATTRIBUTION } from "@/server/geocoder/photon";
import { readOrganizationDefaultView } from "@/server/settings/app-settings";
import { what3wordsClient } from "@/server/what3words/what3words-service";
import {
  geocodeAddressAction,
  nearestAddressAction,
  what3wordsAtAction,
  what3wordsPositionAction,
} from "./actions";
import { listRunningFrameOperations } from "./running-frame-operations";

/**
 * Die Startseite: die Lagekarte, auch ohne laufenden Einsatz. Sie zeigt keine
 * Einsatzobjekte, nur Karte, Suche und Standortanzeige; jede Rolle der vollen
 * Anwendung darf sie sehen. In laufende Einsätze (Mitarbeit nur
 * zugewiesene) und zur Übersicht geht es von hier aus.
 */
export default async function Home() {
  const user = await requireUser();
  const db = getDb();
  const notices = await adminNotices(db, user);
  return (
    <GeneralMapView
      running={await listRunningFrameOperations(db, user)}
      organizationDefaultView={await readOrganizationDefaultView(db)}
      tileUrl={mapTileUrl()}
      geocoderAttribution={GEOCODER_ATTRIBUTION}
      hasAdminNotices={
        !!notices &&
        (notices.locked.length > 0 ||
          notices.ownPasskeyMissing ||
          notices.setupLinksUsed.length > 0)
      }
      onGeocode={geocodeAddressAction}
      locationServices={{
        what3words: what3wordsClient()
          ? {
              wordsAt: what3wordsAtAction,
              positionOf: what3wordsPositionAction,
            }
          : null,
        nearestAddress: nearestAddressAction,
      }}
    />
  );
}
