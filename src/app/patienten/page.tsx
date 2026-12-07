import { redirect } from "next/navigation";
import { DeviceHome } from "@/patient-records/DeviceHome";
import { LockScreen, PatientSignedOut } from "@/patient-records/DevicePages";
import { DeviceShell } from "@/patient-records/DeviceShell";
import { offeredKinds } from "@/patient-records/frame-settings";
import { toRecordListItem } from "@/patient-records/record-data";
import { getCurrentUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listAnnouncements } from "@/server/patient-records/announcements";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import { deviceLabel } from "@/server/patient-records/patient-devices";
import {
  patientContext,
  patientDevicePage,
} from "@/server/patient-records/patient-session";
import { uhsBoard } from "@/server/patient-records/placements";
import { listRecords } from "@/server/patient-records/records";
import { listHandedIncidents } from "@/server/uhs/uhs-handovers";
import { listUhsSections } from "@/server/uhs/uhs-sections";
import { toAnnouncedItem, toBoardItem, toHandedItem } from "@/uhs/board-item";
import { UhsBoard } from "@/uhs/UhsBoard";
import {
  createRecordAction,
  keepUnlockedAction,
  lockDeviceAction,
  signOutDeviceAction,
  unlockDeviceAction,
} from "./actions";
import {
  admitHandoverAction,
  admitToSectionAction,
  createUhsSectionAction,
  finishHandoverAction,
  moveUhsSectionAction,
  placeRecordAction,
  retireUhsSectionAction,
  updateUhsSectionAction,
} from "./uhs-actions";

/**
 * Die Startseite eines UHS- oder Helfergeräts (Spezifikation 20, Etappe 3):
 * gesperrt nur die Sperre, sonst neue Protokolle und die eigenen.
 */
export default async function PatientenPage() {
  const page = await patientDevicePage();
  const role = (await getCurrentUser())?.role;
  const helfer = role === "helfer";
  // Helfer arbeiten über das Konto unter „Mein Dienst“ (Spezifikation 24);
  // dort steht auch, was ihnen fehlt (Einteilung, zweiter Faktor). Ein
  // Funktionskonto ohne Zuteilung als UHS-Tablet wartet auf seiner Startseite.
  if (!page) {
    if (helfer) redirect("/h");
    if (role === "funktion") redirect("/geraet");
    return <PatientSignedOut />;
  }
  const { device } = page;
  if (helfer && device.viaAccount && device.kind === "helfer") redirect("/h");
  if (device.locked) {
    return (
      <LockScreen
        deviceLabel={deviceLabel(device)}
        onUnlock={unlockDeviceAction}
        operators={page.operators}
      />
    );
  }
  const records = await listRecords(patientContext(), {
    kind: "device",
    device,
  });
  const board =
    device.kind === "uhs" && device.stationId
      ? await uhsBoardOf(
          device.frameOperationId,
          device.stationId,
          !device.uhsHelper,
        )
      : undefined;
  const settings = await readFramePatientSettings(
    getDb(),
    device.frameOperationId,
  );
  return (
    <DeviceShell
      deviceLabel={deviceLabel(device)}
      operator={device.operator}
      frameOperationName={page.frameOperationName}
      locks={device.kind === "uhs" && !device.viaAccount}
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
        onSignOut={
          device.viaAccount || device.tablet ? undefined : signOutDeviceAction
        }
        accountHome={device.viaAccount}
        board={board}
      />
    </DeviceShell>
  );
}

/** Die Belegungstafel eines UHS-Geräts mit Verlegen und Bereichepflege. */
async function uhsBoardOf(
  frameOperationId: string,
  stationId: string,
  lead: boolean,
) {
  const sections = (await listUhsSections(getDb(), frameOperationId)).filter(
    (s) => s.stationId === stationId,
  );
  const pdb = patientContext().pdb;
  const records = await uhsBoard(pdb, frameOperationId, stationId);
  const announced = [
    ...(await listAnnouncements(pdb, frameOperationId, stationId)).map(
      toAnnouncedItem,
    ),
    ...(await listHandedIncidents(getDb(), frameOperationId, stationId)).map(
      toHandedItem,
    ),
  ];
  return {
    numbers: records.map((r) => r.number),
    node: (
      <UhsBoard
        sections={sections.map(({ id, name, places, color }) => ({
          id,
          name,
          places,
          color,
        }))}
        records={records.map(toBoardItem)}
        announced={announced}
        hrefBase="/patienten/"
        onAdmitHandover={admitHandoverAction}
        onFinishHandover={finishHandoverAction}
        onPlace={placeRecordAction}
        onAdmit={admitToSectionAction}
        manage={
          lead
            ? {
                onCreate: createUhsSectionAction,
                onUpdate: updateUhsSectionAction,
                onMove: moveUhsSectionAction,
                onRetire: retireUhsSectionAction,
              }
            : undefined
        }
      />
    ),
  };
}
