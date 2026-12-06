import { DeviceHome } from "@/patient-records/DeviceHome";
import { LockScreen, PatientSignedOut } from "@/patient-records/DevicePages";
import { DeviceShell } from "@/patient-records/DeviceShell";
import { offeredKinds } from "@/patient-records/frame-settings";
import { toRecordListItem } from "@/patient-records/record-data";
import { getDb } from "@/server/db/pg";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import { deviceLabel } from "@/server/patient-records/patient-devices";
import {
  patientContext,
  patientDevicePage,
} from "@/server/patient-records/patient-session";
import { listRecords } from "@/server/patient-records/records";
import {
  createHelperCodeAction,
  createRecordAction,
  keepUnlockedAction,
  lockDeviceAction,
  signOutDeviceAction,
  unlockDeviceAction,
} from "./actions";

/**
 * Die Startseite eines UHS- oder Helfergeräts (Spezifikation 20, Etappe 3):
 * gesperrt nur die Sperre, sonst neue Protokolle und die eigenen.
 */
export default async function PatientenPage() {
  const page = await patientDevicePage();
  if (!page) return <PatientSignedOut />;
  const { device } = page;
  if (device.locked) {
    return (
      <LockScreen
        deviceLabel={deviceLabel(device)}
        onUnlock={unlockDeviceAction}
      />
    );
  }
  const records = await listRecords(patientContext(), {
    kind: "device",
    device,
  });
  const settings = await readFramePatientSettings(
    getDb(),
    device.frameOperationId,
  );
  return (
    <DeviceShell
      deviceLabel={deviceLabel(device)}
      operator={device.operator}
      frameOperationName={page.frameOperationName}
      locks={device.kind === "uhs"}
      onLock={lockDeviceAction}
      onActivity={keepUnlockedAction}
    >
      <DeviceHome
        kind={device.kind}
        records={records.map(toRecordListItem)}
        kinds={offeredKinds(settings)}
        incidents={page.incidents}
        vehicleCallSign={device.vehicle?.callSign ?? null}
        onCreate={createRecordAction}
        onCreateHelperCode={
          device.kind === "uhs" ? createHelperCodeAction : undefined
        }
        onSignOut={signOutDeviceAction}
      />
    </DeviceShell>
  );
}
