import { notFound } from "next/navigation";
import { PatientSecondFactorRequired } from "@/patient-records/DevicePages";
import { PatientOverview } from "@/patient-records/PatientOverview";
import { toRecordListItem } from "@/patient-records/record-data";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { hasRight } from "@/server/auth/permissions";
import { getDb } from "@/server/db/pg";
import { isUuid } from "@/server/db/uuid";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  deviceName,
  listPatientDevices,
} from "@/server/patient-records/patient-devices";
import {
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import {
  listRecords,
  userReadsRecords,
} from "@/server/patient-records/records";
import { listStations } from "@/server/strength/stations";
import {
  createHelperCodeAsLeadAction,
  createUhsCodeAction,
  signOutPatientDeviceAction,
  signOutUhsDevicesAction,
} from "../patient-actions";

/**
 * Die Patientenprotokolle eines Rahmeneinsatzes für Führung und ELW: die
 * Liste ohne Inhalte, für Admin und Führung die Geräte. Kein Lesezugriff im
 * Sinne des Lesezugriffs-Protokolls.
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
  const item = (d: (typeof devices)[number]) => ({
    id: d.id,
    label:
      d.kind === "uhs"
        ? deviceName(d)
        : `${deviceName(d)} · ${d.holderName ?? ""}`,
    lastUsedAt: d.lastUsedAt.toISOString(),
  });
  const stations = leads
    ? (await listStations(db, id)).filter((s) => s.kind === "uhs")
    : [];

  return (
    <PatientOverview
      frameOperationId={id}
      frameOperationName={frameOperation.name}
      records={records.map(toRecordListItem)}
      canRead={userReadsRecords(user.role, closed)}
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
              onCreateHelperCode: createHelperCodeAsLeadAction.bind(null, id),
              onSignOut: signOutPatientDeviceAction,
            }
          : null
      }
    />
  );
}
