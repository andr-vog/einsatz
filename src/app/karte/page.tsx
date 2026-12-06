import { MapWindowWaiting } from "@/map/MapWindowWaiting";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { loadGeneralMap } from "../general-map";

/**
 * Das Kartenfenster ohne Rahmeneinsatz (Knopf auf der Lageführung,
 * Manifest-Shortcut „Kartenfenster“): zeigt die Lagekarte und folgt dem
 * Hauptfenster desselben Rechners auf dessen Rahmeneinsatz.
 */
export default async function KarteWartetPage() {
  const user = await requireUser();
  return <MapWindowWaiting map={await loadGeneralMap(getDb(), user)} />;
}
