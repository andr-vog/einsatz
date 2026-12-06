import { notFound } from "next/navigation";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import { PatientOverview } from "@/patient-records/PatientOverview";
import { toRecordListItem } from "@/patient-records/record-data";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import {
  getPatientDb,
  patientRecordsEnabled,
} from "@/server/patient-records/patient-db";
import {
  deviceName,
  listPatientDevices,
} from "@/server/patient-records/patient-devices";
import {
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { listRecordArchives } from "@/server/patient-records/record-archives";
import {
  listRecords,
  userReadsRecords,
} from "@/server/patient-records/records";
import { listStations } from "@/server/strength/stations";
import { listFrameOperationVehicles } from "@/server/vehicles/frame-operation-vehicles";
import {
  createHelperCodeAsLeadAction,
  createRecordArchivesAction,
  createUhsCodeAction,
  saveFramePatientSettingsAction,
  signOutPatientDeviceAction,
  signOutUhsDevicesAction,
} from "../patient-actions";

/**
 * Die Patientenprotokolle eines Rahmeneinsatzes für Führung und ELW: die
 * Liste ohne Inhalte, für Admin und Führung die Geräte und die Einstellungen
 * des Rahmeneinsatzes, nach dem Ende statt ihrer die Ablage als PDF/A. Kein Lesezugriff im Sinne des
 * Lesezugriffs-Protokolls; den hat erst das Herunterladen.
 */
export default async function PatientenUebersichtPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!(await sessionMaySeePatients())) return <PatientSecondFactorRequired />;
  if (!isUuid(id) || !patientRecordsEnabled()) notFound();
  const db = getDb();
  const frameOperation = await getFrameOperation(db, id);
  if (!frameOperation) notFound();
  const closed = frameOperation.status === "closed";
  const records = await listRecords(patientContext(), {
    kind: "user",
    user,
    frameOperationId: id,
    browser: "",
  });
  const leads = hasRight(user.role, "einsätze-führen") && !closed;
  const devices = leads ? await listPatientDevices(db, id) : [];
  const settings = leads ? await readFramePatientSettings(db, id) : null;
  const item = (d: (typeof devices)[number]) => ({
    id: d.id,
    label:
      d.kind === "uhs"
        ? deviceName(d)
        : [deviceName(d), d.holderName, d.vehicleCallSign]
            .filter(Boolean)
            .join(" · "),
    lastUsedAt: d.lastUsedAt.toISOString(),
  });
  const archives =
    closed && userReadsRecords(user.role, true)
      ? await listRecordArchives(getPatientDb(), id)
      : null;
  const stations = leads
    ? (await listStations(db, id)).filter((s) => s.kind === "uhs")
    : [];
  const vehicles = leads ? await listFrameOperationVehicles(db, id) : [];

  return (
    <PatientOverview
      frameOperationId={id}
      frameOperationName={frameOperation.name}
      records={records.map(toRecordListItem)}
      canRead={userReadsRecords(user.role, closed)}
      ablage={
        archives
          ? {
              archives: archives.map((a) => ({
                number: a.number,
                href: `/rahmeneinsaetze/${id}/patienten/${a.number}/pdf`,
                sha256: a.sha256,
                size: a.size,
              })),
              missing: records.length - archives.length,
              zipHref: `/rahmeneinsaetze/${id}/patienten/ablage`,
              onCreateMissing: createRecordArchivesAction.bind(null, id),
            }
          : null
      }
      settings={
        settings && {
          settings,
          onSave: saveFramePatientSettingsAction.bind(null, id),
        }
      }
      devices={
        leads
          ? {
              stations: stations.map((s) => ({
                id: s.id,
                name: s.name,
                devices: devices
                  .filter((d) => d.kind === "uhs" && d.stationId === s.id)
                  .map(item),
                onCreateCode: createUhsCodeAction.bind(null, s.id),
                onSignOutAll: signOutUhsDevicesAction.bind(null, s.id),
              })),
              helpers: devices.filter((d) => d.kind === "helfer").map(item),
              vehicles: vehicles.map((v) => ({
                id: v.id,
                callSign: v.callSign,
              })),
              onCreateHelperCode: createHelperCodeAsLeadAction.bind(null, id),
              onSignOut: signOutPatientDeviceAction,
            }
          : null
      }
    />
  );
}
