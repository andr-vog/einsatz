import type { Metadata } from "next";
import { addQueuedEntryAction } from "@/app/rahmeneinsaetze/[id]/journal-actions";
import { DeviceHome } from "@/patient-records/DeviceHome";
import { offeredKinds } from "@/patient-records/frame-settings";
import { toRecordListItem } from "@/patient-records/record-data";
import { requireMyService } from "@/server/auth/current-user";
import { actorName } from "@/server/auth/users";
import { getDb } from "@/server/db/pg";
import { uhsHasTablet } from "@/server/devices/device-allocations";
import { findHelfer } from "@/server/helfer/helfer";
import { myService } from "@/server/helfer/my-service";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  accountPatientDevice,
  hasDevicePin,
} from "@/server/patient-records/patient-devices";
import {
  patientContext,
  patientDevicePage,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { listRecords } from "@/server/patient-records/records";
import { vapidKeys } from "@/server/push/push";
import { logoutAction } from "../account/actions";
import { createRecordAction } from "../patienten/actions";
import { MyService } from "./MyService";
import {
  disablePushAction,
  enablePushAction,
  testPushAction,
} from "./push-actions";
import { stepUpProps } from "./step-up-props";

/**
 * Eigenes Web-App-Manifest „Einsatz Helfer“ mit Start auf „Mein Dienst“:
 * Auf dem iPhone kommen Benachrichtigungen nur in einer Web-App vom
 * Home-Bildschirm an (Spezifikation 24).
 */
export const metadata: Metadata = {
  manifest: "/h/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Einsatz Helfer" },
  icons: { apple: "/h/apple-touch-icon.png" },
};

/**
 * „Mein Dienst“, die Startseite der Helfer (Spezifikation 24), über das
 * Konto auch für Führung und Admin erreichbar (Einteilung, Benachrichtigungen):
 * wo der Helfer
 * eingeteilt ist und mit wem, die Notiz der Führung, auf einem Fahrzeug oder
 * Trupp gleich das Erfassen von Patienten mit seinen Protokollen, in einer
 * UHS der Weg zur Belegungstafel (als UHS-Leitung nach dem Schritt nach oben
 * zum zweiten Faktor).
 */
export default async function MyServicePage() {
  const user = await requireMyService();
  const db = getDb();
  const helfer = await findHelfer(db, user.id);
  const entries = await myService(db, user.id);
  // Patienten erfassen Helfer hier; Führung und Admin arbeiten dafür in der
  // vollen Anwendung.
  const own =
    user.role === "helfer" && patientRecordsEnabled()
      ? await accountPatientDevice(db, user.id)
      : null;
  return (
    <MyService
      displayName={helfer?.displayName ?? user.username}
      username={user.username}
      entries={entries.map((e) => ({ ...e, since: e.since.toISOString() }))}
      patients={own?.kind === "helfer" ? await patientsOf() : undefined}
      uhs={
        own?.kind === "uhs"
          ? {
              frameOperationId: own.frameOperationId,
              open: !own.needsSecondFactor || (await sessionMaySeePatients()),
              needsTabletPin:
                own.stationId !== null &&
                (await uhsHasTablet(db, own.stationId)) &&
                !(await hasDevicePin(db, user.id)),
            }
          : undefined
      }
      stepUp={await stepUpProps(db, user.id)}
      backToLead={user.role !== "helfer"}
      push={{
        publicKey: (await vapidKeys(db)).publicKey,
        enable: enablePushAction,
        disable: disablePushAction,
        test: testPushAction,
      }}
      logout={logoutAction}
      offlineJournal={{ author: actorName(user), send: addQueuedEntryAction }}
    />
  );
}

/** Auf einem Fahrzeug oder Trupp: Patienten erfassen und eigene Protokolle. */
async function patientsOf() {
  const page = await patientDevicePage();
  if (!page) return undefined;
  const { device } = page;
  const records = await listRecords(patientContext(), {
    kind: "device",
    device,
  });
  const settings = await readFramePatientSettings(
    getDb(),
    device.frameOperationId,
  );
  return {
    frameOperationId: device.frameOperationId,
    node: (
      <DeviceHome
        kind={device.kind}
        records={records.map(toRecordListItem)}
        kinds={offeredKinds(settings)}
        incidents={page.incidents}
        vehicleCallSign={device.vehicle?.callSign ?? null}
        onCreate={createRecordAction}
      />
    ),
  };
}
