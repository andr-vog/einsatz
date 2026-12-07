"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { offeredKinds } from "@/patient-records/frame-settings";
import type { Queryable } from "@/server/db/db";
import { getDb } from "@/server/db/pg";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import { readFramePatientSettings } from "@/server/patient-records/frame-settings";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  deviceActor,
  keepUhsDeviceUnlocked,
  PATIENT_DEVICE_SIGNED_OUT,
  type PatientDevice,
  UHS_DEVICE_LOCKED,
} from "@/server/patient-records/patient-devices";
import {
  currentPatientDevice,
  patientContext,
} from "@/server/patient-records/patient-session";
import {
  placeRecord,
  sectionOccupied,
} from "@/server/patient-records/placements";
import { createRecord } from "@/server/patient-records/records";
import { finishHandedIncident } from "@/server/uhs/uhs-handovers";
import {
  activeUhsSection,
  createUhsSection,
  moveUhsSection,
  retireUhsSection,
  updateUhsSection,
} from "@/server/uhs/uhs-sections";
import { ValidationError } from "@/server/validation";

/**
 * Die Actions der Belegungstafel eines UHS-Geräts (Spezifikation 22):
 * verlegen, Patienten in einem Bereich aufnehmen, Bereiche pflegen. Nur ein
 * entsperrtes UHS-Gerät, und nur für seine eigene UHS; die UHS kommt aus der
 * Anmeldung, nie aus der Eingabe.
 */

const NOT_SET_UP = "Das Patientenprotokoll ist nicht eingerichtet.";
const ONLY_UHS = "Nur ein UHS-Gerät führt eine Belegung.";
const ONLY_LEAD = "Bereiche pflegt die UHS-Leitung.";

type UhsDevice = PatientDevice & { stationId: string };

async function asUhsDevice<T extends object = ActionResult>(
  run: (device: UhsDevice) => Promise<T | undefined>,
  options: { lead?: true } = {},
): Promise<T | ActionResult> {
  const device = await currentPatientDevice();
  if (!device) return { error: PATIENT_DEVICE_SIGNED_OUT };
  if (!patientRecordsEnabled()) return { error: NOT_SET_UP };
  if (device.locked) return { error: UHS_DEVICE_LOCKED };
  if (device.kind !== "uhs" || device.stationId === null) {
    return { error: ONLY_UHS };
  }
  if (options.lead && device.uhsHelper) return { error: ONLY_LEAD };
  let result: T | undefined;
  try {
    result = await run(device as UhsDevice);
  } catch (err) {
    if (err instanceof ValidationError) return { error: err.message };
    throw err;
  }
  if (!device.viaAccount) await keepUhsDeviceUnlocked(getDb(), device.id);
  publishFrameOperationChanged(device.frameOperationId);
  revalidatePath("/patienten", "layout");
  return result ?? {};
}

/** Die Protokollart einer Aufnahme: Patientenprotokoll, sonst die erste angebotene. */
async function defaultKind(db: Queryable, frameOperationId: string) {
  const kinds = offeredKinds(
    await readFramePatientSettings(db, frameOperationId),
  );
  return kinds.includes("patientenprotokoll") ? "patientenprotokoll" : kinds[0];
}

/** Legt einen Patienten in einen Bereich oder mit null zurück in den Eingang. */
export async function placeRecordAction(
  recordId: string,
  sectionId: string | null,
): Promise<ActionResult> {
  return asUhsDevice(async (device) => {
    await placeRecord(patientContext(), device, recordId, sectionId);
    return undefined;
  });
}

/**
 * Nimmt einen Patienten direkt in einem Bereich auf (Selbstvorsteller): ein
 * neues Protokoll der Art Patientenprotokoll, sonst der ersten angebotenen.
 */
export async function admitToSectionAction(
  sectionId: string,
): Promise<ActionResult & { number?: number }> {
  return asUhsDevice(async (device) => {
    const ctx = patientContext();
    await activeUhsSection(ctx.db, sectionId, device.stationId);
    const kind = await defaultKind(ctx.db, device.frameOperationId);
    const { id, number } = await createRecord(ctx, device, { kind });
    await placeRecord(ctx, device, id, sectionId);
    return { number };
  });
}

/** Legt einen Bereich der eigenen UHS an. */
export async function createUhsSectionAction(
  section: unknown,
): Promise<ActionResult> {
  return asUhsDevice(
    async (device) => {
      await createUhsSection(getDb(), {
        stationId: device.stationId,
        section,
        actor: deviceActor(device),
      });
      return undefined;
    },
    { lead: true },
  );
}

/** Ändert Name, Plätze oder Farbe eines Bereichs der eigenen UHS. */
export async function updateUhsSectionAction(
  sectionId: string,
  section: unknown,
): Promise<ActionResult> {
  return asUhsDevice(
    async (device) => {
      await updateUhsSection(getDb(), {
        sectionId,
        section,
        actor: deviceActor(device),
        stationId: device.stationId,
      });
      return undefined;
    },
    { lead: true },
  );
}

/** Schiebt einen Bereich der eigenen UHS nach oben oder unten. */
export async function moveUhsSectionAction(
  sectionId: string,
  direction: string,
): Promise<ActionResult> {
  return asUhsDevice(
    async (device) => {
      await moveUhsSection(getDb(), {
        sectionId,
        direction,
        stationId: device.stationId,
      });
      return undefined;
    },
    { lead: true },
  );
}

/** Legt einen leeren Bereich der eigenen UHS still. */
export async function retireUhsSectionAction(
  sectionId: string,
): Promise<ActionResult> {
  return asUhsDevice(
    async (device) => {
      const ctx = patientContext();
      await retireUhsSection(ctx.db, {
        sectionId,
        actor: deviceActor(device),
        stationId: device.stationId,
        occupied: (id) => sectionOccupied(ctx.pdb, device.frameOperationId, id),
      });
      return undefined;
    },
    { lead: true },
  );
}

/**
 * Markiert einen Einsatz, den die Einsatzleitung an diese UHS übergab, als
 * erledigt: Er verschwindet aus „Angekündigt“.
 */
export async function finishHandoverAction(
  incidentId: string,
): Promise<ActionResult> {
  return asUhsDevice(async (device) => {
    await finishHandedIncident(getDb(), device, incidentId);
    return undefined;
  });
}

/**
 * Nimmt den Patienten eines Einsatzes auf, den die Einsatzleitung an diese
 * UHS übergab: ein neues Protokoll, mit dem Einsatz verknüpft (Nummer,
 * Stichwort, Adresse vorbelegt), im Eingang. Die Übergabe ist damit erledigt.
 */
export async function admitHandoverAction(
  incidentId: string,
): Promise<ActionResult & { number?: number }> {
  return asUhsDevice(async (device) => {
    const ctx = patientContext();
    const kind = await defaultKind(ctx.db, device.frameOperationId);
    const { number } = await createRecord(ctx, device, { kind, incidentId });
    await finishHandedIncident(getDb(), device, incidentId);
    return { number };
  });
}
