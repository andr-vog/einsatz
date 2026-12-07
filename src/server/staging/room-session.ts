import "server-only";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { type RoomDevice, roomTabletDevice } from "./room-devices";

/**
 * Das BR-Tablet dieser Anfrage, oder null: ein Funktionskonto mit Zuteilung
 * an einen Bereitstellungsraum (Spezifikation 24).
 */
export async function currentRoomDevice(): Promise<RoomDevice | null> {
  const user = await getCurrentUser();
  return user?.role === "funktion" ? roomTabletDevice(getDb(), user.id) : null;
}
