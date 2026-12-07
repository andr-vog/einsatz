import { redirect } from "next/navigation";
import { DeviceWaiting } from "@/devices/DeviceWaiting";
import { requireFunctionAccount } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { allocationOf } from "@/server/devices/device-allocations";
import { logoutAction } from "../account/actions";

/**
 * Die Startseite eines ortsfesten Geräts (Funktionskonto, Spezifikation 24):
 * Ist es einem Rahmeneinsatz zugeteilt, geht es gleich an seine Arbeit, eine
 * Anzeige zum Dashboard. Sonst wartet es hier und schaut regelmäßig nach.
 */
export default async function GeraetPage() {
  const user = await requireFunctionAccount();
  const allocation = await allocationOf(getDb(), user.id);
  if (allocation?.kind === "anzeige") {
    redirect(`/rahmeneinsaetze/${allocation.frameOperationId}/dashboard`);
  }
  return <DeviceWaiting name={user.username} logout={logoutAction} />;
}
