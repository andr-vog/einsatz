import { DashboardWaiting } from "@/dashboard/DashboardWaiting";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listRunningFrameOperations } from "../running-frame-operations";

/**
 * Das Dashboard-Fenster ohne Rahmeneinsatz (Knopf auf der Lageführung,
 * Manifest-Shortcut „Dashboard“): folgt dem Hauptfenster desselben Rechners
 * oder wählt den laufenden Rahmeneinsatz (Spezifikation 23).
 */
export default async function DashboardWartetPage() {
  const user = await requireRight("einsätze-mitarbeiten");
  return (
    <DashboardWaiting
      running={await listRunningFrameOperations(getDb(), user)}
    />
  );
}
