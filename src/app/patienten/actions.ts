"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { getDb } from "@/server/db/pg";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import {
  announceRecord,
  withdrawAnnouncement,
} from "@/server/patient-records/announcements";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  deviceActor,
  keepUhsDeviceUnlocked,
  lockTablet,
  lockUhsDevice,
  PATIENT_DEVICE_SIGNED_OUT,
  type PatientDevice,
  signOutPatientDevice,
  UHS_DEVICE_LOCKED,
  unlockTablet,
  unlockUhsDevice,
} from "@/server/patient-records/patient-devices";
import {
  clearPatientCookie,
  currentPatientDevice,
  patientContext,
} from "@/server/patient-records/patient-session";
import {
  addRecordAddendum,
  closeIncidentFromDevice,
  createRecord,
  type DeviceIncident,
  finishRecord,
  linkRecordIncident,
  type RecordEnd,
  saveRecordValues,
} from "@/server/patient-records/records";
import { ValidationError } from "@/server/validation";

/**
 * Die Actions eines UHS- oder Helfergeräts (Spezifikation 20, Etappe 3):
 * Jede nimmt Rahmeneinsatz, UHS bzw. Helfer aus der Anmeldung des Geräts,
 * nie aus der Eingabe. Ein gesperrtes UHS-Gerät darf nur entsperren; jede
 * andere Bedienung hält es entsperrt. Live erfahren Führung und ELW nur, dass
 * sich etwas geändert hat, nie was.
 */

const NOT_SET_UP = "Das Patientenprotokoll ist nicht eingerichtet.";
const NO_LOCK = "Nur ein UHS-Gerät hat eine Sperre.";

async function asDevice<T extends object = ActionResult>(
  run: (device: PatientDevice) => Promise<T | undefined>,
  options: { whileLocked?: true } = {},
): Promise<T | ActionResult> {
  const device = await currentPatientDevice();
  if (!device) return { error: PATIENT_DEVICE_SIGNED_OUT };
  if (!patientRecordsEnabled()) return { error: NOT_SET_UP };
  if (device.locked && !options.whileLocked) {
    return { error: UHS_DEVICE_LOCKED };
  }
  let result: T | undefined;
  try {
    result = await run(device);
  } catch (err) {
    if (err instanceof ValidationError) return { error: err.message };
    throw err;
  }
  if (device.kind === "uhs" && !device.viaAccount && !options.whileLocked) {
    await keepUhsDeviceUnlocked(getDb(), device.id);
  }
  publishFrameOperationChanged(device.frameOperationId);
  revalidatePath("/patienten", "layout");
  return result ?? {};
}

/** Legt ein Protokoll an; liefert seine Nummer. */
export async function createRecordAction(
  kind: string,
  incidentId: string | null,
  lateEntry: boolean,
): Promise<ActionResult & { number?: number }> {
  return asDevice(async (device) => {
    const { number } = await createRecord(patientContext(), device, {
      kind,
      incidentId,
      lateEntry,
    });
    return { number };
  });
}

/** Speichert geänderte Werte; liefert die neuen Stände je Feld. */
export async function saveRecordValuesAction(
  recordId: string,
  changes: { key: string; value: unknown; base: string | null }[],
): Promise<ActionResult & { versions?: Record<string, string> }> {
  return asDevice(async (device) => ({
    versions: await saveRecordValues(
      patientContext(),
      device,
      recordId,
      changes,
    ),
  }));
}

/**
 * Was nach Abschluss oder Übergabe zurückkommt: der Einsatz, nach dessen
 * Abschluss das Gerät jetzt fragt, wenn es ihn abschließen darf.
 */
export type FinishResult = ActionResult & {
  incidentToClose?: { id: string; label: string };
};

const incidentChoice = (incident: DeviceIncident) => ({
  id: incident.id,
  label: `E ${incident.number} ${incident.title}`,
});

async function finish(recordId: string, end: RecordEnd): Promise<FinishResult> {
  return asDevice(async (device) => {
    const { incidentToClose } = await finishRecord(
      patientContext(),
      device,
      recordId,
      end,
    );
    return incidentToClose
      ? { incidentToClose: incidentChoice(incidentToClose) }
      : undefined;
  });
}

/** Schließt ein Protokoll ab. */
export async function closeRecordAction(
  recordId: string,
  input: { closure: string; callSign?: string; destination?: string },
): Promise<FinishResult> {
  return finish(recordId, input);
}

/**
 * Übergibt ein Protokoll an eine UHS („Übergabe an UHS“ beim Abschluss); das
 * Protokoll bleibt offen und die UHS führt es weiter.
 */
export async function handOverRecordAction(
  recordId: string,
  stationId: string,
): Promise<FinishResult> {
  return finish(recordId, { handOverTo: stationId });
}

/**
 * Kündigt den Patienten eines Protokolls, das das Helfergerät führt, einer
 * UHS an (Spezifikation 22, Etappe 3).
 */
export async function announceRecordAction(
  recordId: string,
  stationId: string,
  minutes: number | null,
): Promise<ActionResult> {
  return asDevice(async (device) => {
    await announceRecord(patientContext(), device, recordId, {
      stationId,
      minutes,
    });
    return undefined;
  });
}

/** Zieht die Ankündigung eines Protokolls zurück. */
export async function withdrawAnnouncementAction(
  recordId: string,
): Promise<ActionResult> {
  return asDevice(async (device) => {
    await withdrawAnnouncement(patientContext(), device, recordId);
    return undefined;
  });
}

/**
 * Schließt nach dem Abschluss eines Protokolls den Einsatz des Fahrzeugs ab,
 * wenn das Helfergerät das darf.
 */
export async function closeIncidentAction(
  incidentId: string,
): Promise<ActionResult> {
  return asDevice(async (device) => {
    await closeIncidentFromDevice(patientContext(), device, incidentId);
    return undefined;
  });
}

/** Schreibt einen Nachtrag an ein abgeschlossenes Protokoll. */
export async function addRecordAddendumAction(
  recordId: string,
  text: string,
): Promise<ActionResult> {
  return asDevice(async (device) => {
    await addRecordAddendum(patientContext(), device, recordId, text);
    return undefined;
  });
}

/** Verknüpft ein Protokoll mit einem Einsatz oder löst die Verknüpfung. */
export async function linkRecordIncidentAction(
  recordId: string,
  incidentId: string | null,
): Promise<ActionResult> {
  return asDevice(async (device) => {
    await linkRecordIncident(patientContext(), device, recordId, incidentId);
    return undefined;
  });
}

/**
 * Entsperrt ein UHS-Gerät mit PIN; wer bedient, nennt seinen Namen. Am
 * UHS-Tablet wählt er sich aus der Liste und nimmt seine Tablet-PIN.
 */
export async function unlockDeviceAction(
  pin: string,
  operator: string,
): Promise<ActionResult> {
  return asDevice(
    async (device) => {
      if (device.kind !== "uhs" || device.viaAccount) {
        throw new ValidationError(NO_LOCK);
      }
      // Am UHS-Tablet (Funktionskonto) ist `operator` die gewählte Person.
      if (device.tablet) {
        await unlockTablet(getDb(), { device, userId: operator, pin });
        return undefined;
      }
      await unlockUhsDevice(getDb(), { deviceId: device.id, pin, operator });
      return undefined;
    },
    { whileLocked: true },
  );
}

/** Sperrt ein UHS-Gerät sofort. */
export async function lockDeviceAction(): Promise<ActionResult> {
  return asDevice(
    async (device) => {
      if (device.kind !== "uhs" || device.viaAccount) {
        throw new ValidationError(NO_LOCK);
      }
      if (device.tablet) await lockTablet(getDb(), device.id);
      else await lockUhsDevice(getDb(), device.id);
      return undefined;
    },
    { whileLocked: true },
  );
}

/** Zeigt, dass das UHS-Gerät bedient wird: Die Sperre greift später. */
export async function keepUnlockedAction(): Promise<ActionResult> {
  return asDevice(async () => undefined);
}

/** Meldet dieses Gerät ab. */
export async function signOutDeviceAction(): Promise<ActionResult> {
  return asDevice(
    async (device) => {
      if (device.viaAccount) {
        throw new ValidationError(
          "Über das eigene Konto meldest du dich unter „Mein Dienst“ ab.",
        );
      }
      if (device.tablet) {
        throw new ValidationError(
          "Das UHS-Tablet gibt die Führung frei, indem sie die Zuteilung beendet.",
        );
      }
      await signOutPatientDevice(getDb(), {
        deviceId: device.id,
        frameOperationId: device.frameOperationId,
        actor: deviceActor(device),
      });
      await clearPatientCookie();
      return undefined;
    },
    { whileLocked: true },
  );
}
