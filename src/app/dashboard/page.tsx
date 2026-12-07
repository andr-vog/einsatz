import { DashboardWaiting } from "@/dashboard/DashboardWaiting";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listRunningFrameOperations } from "../running-frame-operations";

/**
 * Das Dashboard-Fenster ohne Rahmeneinsatz (Knopf auf der Lageführung,
 * Manifest-Shortcut „Dashboard“): folgt dem Hauptfenster desselben Rechners
 * oder wählt den laufenden Rahmeneinsatz (Spezifikation 23). Jeder in der
 * vollen Anwendung, auch die Führung aus der Einteilung; die Auswahl zeigt nur
 * die Rahmeneinsätze, die der Nutzer sieht.
 */
export default async function DashboardWartetPage() {
  const user = await requireUser();
  return (
    <DashboardWaiting
      running={await listRunningFrameOperations(getDb(), user)}
    />
  );
}
