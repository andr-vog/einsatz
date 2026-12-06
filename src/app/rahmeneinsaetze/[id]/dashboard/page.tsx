import { notFound } from "next/navigation";
import {
  createDashboardAction,
  deleteDashboardAction,
  saveDashboardAction,
  saveNoteAction,
} from "@/app/dashboard/actions";
import { DashboardView } from "@/dashboard/DashboardView";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { loadDashboardData } from "@/server/dashboards/dashboard-data";
import { listDashboards } from "@/server/dashboards/dashboards";
import { getDb } from "@/server/db/pg";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";

/**
 * Das Dashboard-Fenster eines Rahmeneinsatzes (Spezifikation 23): eine
 * Anzeige aus Bausteinen, gekoppelt an das Hauptfenster desselben Rechners.
 * Dieselben Rechte wie die Lageansicht; Dashboards ändern nur Admin und
 * Führung.
 */
export default async function DashboardFensterPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  const db = getDb();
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
    />
  );
}
