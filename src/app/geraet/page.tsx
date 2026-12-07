import { redirect } from "next/navigation";
import { DeviceWaiting } from "@/devices/DeviceWaiting";
import { requireFunctionAccount } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  allocationOf,
  deviceKindOf,
} from "@/server/devices/device-allocations";
import { logoutAction } from "../account/actions";

/**
 * Die Startseite eines ortsfesten Geräts (Funktionskonto, Spezifikation 24):
 * Ist es einem Rahmeneinsatz zugeteilt, geht es gleich an seine Arbeit, eine
 * Anzeige zum Dashboard, ein UHS-Tablet zur Belegungstafel seiner UHS, ein
 * BR-Tablet zur Raumansicht. Sonst wartet es hier und schaut regelmäßig nach.
 */
export default async function GeraetPage() {
  const user = await requireFunctionAccount();
  const db = getDb();
  const allocation = await allocationOf(db, user.id);
  if (allocation?.kind === "anzeige") {
    redirect(`/rahmeneinsaetze/${allocation.frameOperationId}/dashboard`);
  }
  if (allocation?.kind === "uhs") redirect("/patienten");
  if (allocation?.kind === "bereitstellungsraum") redirect("/raum");
  return (
    <DeviceWaiting
      name={user.username}
      kind={(await deviceKindOf(db, user.id)) ?? "anzeige"}
      logout={logoutAction}
    />
  );
}
