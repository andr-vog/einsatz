import { Text } from "@mantine/core";
import { recordLabel } from "@/patient-records/closures";
import { LockScreen, PatientSignedOut } from "@/patient-records/DevicePages";
import { DeviceShell } from "@/patient-records/DeviceShell";
import { RecordView } from "@/patient-records/RecordView";
import { toRecordData } from "@/patient-records/record-data";
import { deviceLabel } from "@/server/patient-records/patient-devices";
import {
  patientContext,
  patientDevicePage,
} from "@/server/patient-records/patient-session";
import { readRecord } from "@/server/patient-records/records";
import {
  keepUnlockedAction,
  lockDeviceAction,
  unlockDeviceAction,
} from "../../actions";

/**
 * Die Übergabe-Ansicht für den Rettungsdienst: oben die Kurzübersicht, dann
 * alles Ausgefüllte ohne Statistik, zum Zeigen oder Drucken.
 */
export default async function PatientenUebergabePage({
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
  return (
    <DeviceShell
      deviceLabel={deviceLabel(device)}
      operator={device.operator}
      frameOperationName={page.frameOperationName}
      locks={device.kind === "uhs"}
      onLock={lockDeviceAction}
      onActivity={keepUnlockedAction}
      back={
        detail
          ? { href: `/patienten/${nr}`, label: recordLabel(Number(nr)) }
          : { href: "/patienten", label: "Übersicht" }
      }
    >
      {detail ? (
        <RecordView
          data={toRecordData(detail)}
          variant="übergabe"
          now={new Date()}
        />
      ) : (
        <Text>
          Dieses Protokoll gibt es nicht oder nicht mehr für dieses Gerät.
        </Text>
      )}
    </DeviceShell>
  );
}
