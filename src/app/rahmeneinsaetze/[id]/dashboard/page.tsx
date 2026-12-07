import { notFound } from "next/navigation";
import {
  createDashboardAction,
  deleteDashboardAction,
  saveDashboardAction,
  saveNoteAction,
} from "@/app/dashboard/actions";
import { DashboardView } from "@/dashboard/DashboardView";
import { LOOK_AGAIN_MS } from "@/devices/DeviceWaiting";
import {
  currentSessionToken,
  requireFrameOperationRight,
} from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { recordSessionUse } from "@/server/auth/sessions";
import { loadDashboardData } from "@/server/dashboards/dashboard-data";
import { listDashboards } from "@/server/dashboards/dashboards";
import { getDb } from "@/server/db/pg";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";

/**
 * Das Dashboard-Fenster eines Rahmeneinsatzes (Spezifikation 23): eine
 * Anzeige aus Bausteinen, gekoppelt an das Hauptfenster desselben Rechners.
 * Dieselben Rechte wie die Lageansicht; Dashboards ändern nur Admin und
 * Führung. Dazu eine Anzeige (Funktionskonto, Spezifikation 24) im
 * Rahmeneinsatz, dem sie zugeteilt ist: Sie schaut regelmäßig nach, ob das
 * noch gilt, und geht sonst auf ihre Startseite zurück.
 */
export default async function DashboardFensterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireFrameOperationRight("lage-ansehen", id);
  const db = getDb();
  const display = user.role === "funktion";
  if (display) {
    // Eine Anzeige zeigt nur an; dass sie das tut, ist ihre Nutzung und hält
    // die Anmeldung am Leben, auch über einen langen Dienst.
    const token = await currentSessionToken();
    if (token) await recordSessionUse(db, token);
  }
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation) notFound();
  return (
    <DashboardView
      data={await loadDashboardData(db, frameOperation)}
      dashboards={(await listDashboards(db)).map((d) => ({
        id: d.id,
        name: d.name,
        standard: d.standard,
        layout: d.layout,
      }))}
      canEdit={hasRight(user.role, "einsätze-führen")}
      onCreate={createDashboardAction}
      onSave={saveDashboardAction}
      onDelete={deleteDashboardAction}
      onSaveNote={saveNoteAction}
      lookAgainMs={display ? LOOK_AGAIN_MS : undefined}
    />
  );
}
