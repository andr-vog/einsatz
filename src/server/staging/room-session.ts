import "server-only";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  findRoomDevice,
  type RoomDevice,
  roomTabletDevice,
} from "./room-devices";

/**
 * Wie lange der Browser das Cookie behält. Gültig ist die Sitzung bis zum
 * Abmelden, zum Abschluss oder bis sie zu lange unbenutzt war.
 */
const ROOM_COOKIE_MAX_AGE_S = 60 * 60 * 24 * 7;

/**
 * Das Cookie eines Raumgeräts: nur unter /raum, getrennt von der Sitzung
 * eines Nutzers. In Produktion `__Secure-…` (nur über HTTPS); `__Host-` ginge
 * nur mit `path=/`.
 */
function roomCookie() {
  const secure = process.env.NODE_ENV === "production";
  return {
    name: secure ? "__Secure-einsatz_raum" : "einsatz_raum",
    attributes: {
      httpOnly: true,
      sameSite: "strict",
      secure,
      path: "/raum",
    } as const,
  };
}

/** Setzt das Cookie des Raumgeräts nach dem Einlösen eines Codes. */
export async function setRoomCookie(token: string): Promise<void> {
  const { name, attributes } = roomCookie();
  (await cookies()).set(name, token, {
    ...attributes,
    maxAge: ROOM_COOKIE_MAX_AGE_S,
  });
}

/** Das Sitzungs-Token des Raumgeräts dieser Anfrage, falls ein Cookie da ist. */
export async function roomDeviceToken(): Promise<string | undefined> {
  return (await cookies()).get(roomCookie().name)?.value;
}

/**
 * Das angemeldete Raumgerät dieser Anfrage, oder null: per Code
 * angemeldet (Cookie) oder ein BR-Tablet, also ein Funktionskonto mit
 * Zuteilung an einen Bereitstellungsraum (Spezifikation 24).
 */
export async function currentRoomDevice(): Promise<RoomDevice | null> {
  const token = await roomDeviceToken();
  const byCode = token ? await findRoomDevice(getDb(), token) : null;
  if (byCode) return byCode;
  const user = await getCurrentUser();
  return user?.role === "funktion" ? roomTabletDevice(getDb(), user.id) : null;
}
