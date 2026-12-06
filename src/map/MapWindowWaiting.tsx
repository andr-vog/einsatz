"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { GeneralMapView, type GeneralMapViewProps } from "./GeneralMapView";
import { useWindowLink } from "./useWindowLink";

/**
 * Das Kartenfenster ohne Rahmeneinsatz (`/karte`, Knopf auf der Lageführung,
 * Manifest-Shortcut): zeigt die Lagekarte, bis das Hauptfenster dieses
 * Rechners einen Rahmeneinsatz zeigt, und wechselt dann auf dessen Karte.
 */
export function MapWindowWaiting({ map }: { map: GeneralMapViewProps }) {
  const router = useRouter();
  const { peer } = useWindowLink({ role: "map", frameOperationId: "" });
  const followed = peer.open ? peer.frameOperationId : null;
  useEffect(() => {
    if (followed) router.replace(`/rahmeneinsaetze/${followed}/karte`);
  }, [followed, router]);
  return <GeneralMapView {...map} mapWindow />;
}
