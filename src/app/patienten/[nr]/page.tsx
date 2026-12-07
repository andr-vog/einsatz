import { Text } from "@mantine/core";
import { LockScreen, PatientSignedOut } from "@/patient-records/DevicePages";
import { DeviceShell } from "@/patient-records/DeviceShell";
import { RecordEditor } from "@/patient-records/RecordEditor";
import { AddendumForm, RecordView } from "@/patient-records/RecordView";
import { toRecordData } from "@/patient-records/record-data";
import { currentAnnouncement } from "@/server/patient-records/announcements";
import { deviceLabel } from "@/server/patient-records/patient-devices";
import {
  patientContext,
  patientDevicePage,
} from "@/server/patient-records/patient-session";
import { readRecord } from "@/server/patient-records/records";
import { AnnouncePanel } from "@/uhs/AnnouncePanel";
import {
  addRecordAddendumAction,
  announceRecordAction,
  closeIncidentAction,
  closeRecordAction,
  handOverRecordAction,
  keepUnlockedAction,
  linkRecordIncidentAction,
  lockDeviceAction,
  saveRecordValuesAction,
  unlockDeviceAction,
  withdrawAnnouncementAction,
} from "../actions";

/**
 * Ein Protokoll am Gerät: offen und beim Gerät die Erfassung, sonst die
 * Ansicht, an einem abgeschlossenen der UHS mit Nachtrag. Jeder Aufruf steht
 * im Lesezugriffs-Protokoll.
 */
export default async function PatientenProtokollPage({
  params,
}: {
  params: Promise<{ nr: string }>;
}) {
  const page = await patientDevicePage();
  if (!page) return <PatientSignedOut />;
  const { device } = page;
  if (device.locked) {
    return (
      <LockScreen
        deviceLabel={deviceLabel(device)}
        onUnlock={unlockDeviceAction}
        operators={page.operators}
      />
    );
  }
  const { nr } = await params;
  const detail = /^\d{1,9}$/.test(nr)
    ? await readRecord(patientContext(), { kind: "device", device }, Number(nr))
    : null;
  const data = detail && toRecordData(detail);
  // Ein Helfer kündigt sein offenes Protokoll einer UHS an (Spezifikation 22).
  const announcing = device.kind === "helfer" && data?.access.write;
  const announcement =
    announcing && data
      ? await currentAnnouncement(patientContext().pdb, data.id)
      : null;
  return (
    <DeviceShell
      deviceLabel={deviceLabel(device)}
      operator={device.operator}
      frameOperationName={page.frameOperationName}
      locks={device.kind === "uhs"}
      onLock={lockDeviceAction}
      onActivity={keepUnlockedAction}
      back={{ href: "/patienten", label: "Übersicht" }}
    >
      {!data ? (
        <Text>
          Dieses Protokoll gibt es nicht oder nicht mehr für dieses Gerät.
        </Text>
      ) : data.access.write ? (
        <RecordEditor
          data={data}
          incidents={page.incidents}
          stations={page.stations.filter(
            (s) => device.kind === "helfer" || s.id !== device.stationId,
          )}
          onSave={saveRecordValuesAction}
          onClose={closeRecordAction}
          onHandOver={handOverRecordAction}
          onCloseIncident={
            device.kind === "helfer" ? closeIncidentAction : undefined
          }
          onLinkIncident={linkRecordIncidentAction}
          header={
            announcing && (
              <AnnouncePanel
                recordId={data.id}
                stations={page.stations}
                current={
                  announcement && {
                    stationId: announcement.stationId,
                    expectedAt: announcement.expectedAt?.toISOString() ?? null,
                  }
                }
                onAnnounce={announceRecordAction}
                onWithdraw={withdrawAnnouncementAction}
              />
            )
          }
        />
      ) : (
        <RecordView data={data} variant="voll" now={new Date()}>
          {data.access.addend && (
            <AddendumForm recordId={data.id} onAdd={addRecordAddendumAction} />
          )}
        </RecordView>
      )}
    </DeviceShell>
  );
}
