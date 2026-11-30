import { MapWindowWaiting } from "@/map/MapWindowWaiting";
import { requireUser } from "@/server/auth/current-user";

/**
 * Das Kartenfenster ohne Rahmeneinsatz (Manifest-Shortcut „Kartenfenster“):
 * folgt dem Hauptfenster desselben Rechners auf dessen Rahmeneinsatz.
 */
export default async function KarteWartetPage() {
  await requireUser();
  return <MapWindowWaiting />;
}
