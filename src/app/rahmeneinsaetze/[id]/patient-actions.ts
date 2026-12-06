"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import {
  frameOperationOfPatientDevice,
  frameOperationOfStation,
} from "@/server/frame-operations/frame-operation-of";
import { saveFramePatientSettings } from "@/server/patient-records/frame-settings";
import {
  createHelperCode,
  createUhsCode,
  signOutPatientDevice,
  signOutUhsDevices,
} from "@/server/patient-records/patient-devices";
import { patientContext } from "@/server/patient-records/patient-session";
import { createRecordArchives } from "@/server/patient-records/record-archives";
import { ValidationError } from "@/server/validation";
import {
  changeFrameOperation,
  frameOperationAction,
} from "./frame-operation-action";

/**
 * Die Geräte des Patientenprotokolls aus Sicht der Führung (Spezifikation
 * 20, Etappe 3): QR-Codes für UHS-Geräte und Helfergeräte, Abmelden. Nur
 * Admin und Führung; Inhalte von Protokollen berühren diese Actions nicht.
 */

type CodeResult = ActionResult & { code?: string; expiresAt?: string };

const revalidatePatients = (frameOperationId: string) =>
  revalidatePath(`/rahmeneinsaetze/${frameOperationId}/patienten`);

/** Ein QR-Code, mit dem sich genau ein Tablet als UHS-Gerät der UHS anmeldet. */
export async function createUhsCodeAction(
  stationId: string,
): Promise<CodeResult> {
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationOfStation(stationId),
  );
  let created: { code: string; expiresAt: Date } | undefined;
  const { error } = await changeFrameOperation(async () => {
    const result = await createUhsCode(getDb(), {
      stationId,
      actor: user.username,
    });
    created = result;
    revalidatePatients(result.frameOperationId);
    return result.frameOperationId;
  });
  if (error !== undefined || !created) return { error };
  return { code: created.code, expiresAt: created.expiresAt.toISOString() };
}

/** Meldet alle UHS-Geräte der UHS ab. */
export async function signOutUhsDevicesAction(
  stationId: string,
): Promise<ActionResult> {
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationOfStation(stationId),
  );
  const { error } = await changeFrameOperation(async () => {
    const frameOperationId = await signOutUhsDevices(getDb(), {
      stationId,
      actor: user.username,
    });
    revalidatePatients(frameOperationId);
    return frameOperationId;
  });
  return error === undefined ? {} : { error };
}

/**
 * Ein QR-Code für das Helfergerät eines eingeteilten Helfers, ausgegeben von
 * der Führung (Entscheidung 3), fest zugeteilt einem eingesetzten Fahrzeug
 * (`vehicleId`, Andreas 06.12.2026) oder keinem.
 */
export async function createHelperCodeAsLeadAction(
  frameOperationId: string,
  vehicleId: string | null = null,
): Promise<CodeResult> {
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationId,
  );
  let created: { code: string; expiresAt: Date } | undefined;
  const { error } = await changeFrameOperation(async () => {
    created = await createHelperCode(getDb(), {
      frameOperationId,
      stationId: null,
      vehicleId,
      actor: user.username,
    });
    revalidatePatients(frameOperationId);
    return frameOperationId;
  });
  if (error !== undefined || !created) return { error };
  return { code: created.code, expiresAt: created.expiresAt.toISOString() };
}

/** Meldet ein einzelnes UHS- oder Helfergerät ab. */
export async function signOutPatientDeviceAction(
  deviceId: string,
): Promise<ActionResult> {
  const frameOperationOf = frameOperationOfPatientDevice(deviceId);
  const user = await requireFrameOperationRight(
    "einsätze-führen",
    frameOperationOf,
  );
  const { error } = await changeFrameOperation(async () => {
    const frameOperationId = await frameOperationOf(getDb());
    if (!frameOperationId) throw new ValidationError("Gerät nicht gefunden.");
    await signOutPatientDevice(getDb(), {
      deviceId,
      frameOperationId,
      actor: user.username,
    });
    revalidatePatients(frameOperationId);
    return frameOperationId;
  });
  return error === undefined ? {} : { error };
}

/**
 * Holt die PDF/A der Patientenprotokolle eines abgeschlossenen
 * Rahmeneinsatzes nach, die beim Abschluss nicht entstanden sind
 * (Entscheidung 19). Liest keine Inhalte für den Nutzer.
 */
export async function createRecordArchivesAction(
  frameOperationId: string,
): Promise<ActionResult> {
  const result = await frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationId,
      whenClosed: true,
    },
    async (_db, user) => {
      await createRecordArchives(
        patientContext(),
        frameOperationId,
        user.username,
      );
      return frameOperationId;
    },
  );
  if (!result.error) revalidatePatients(frameOperationId);
  return result;
}

/**
 * Stellt das Patientenprotokoll des Rahmeneinsatzes ein: abgeschaltete
 * Protokollarten und ergänzte Felder. Gilt für danach angelegte Protokolle.
 */
export async function saveFramePatientSettingsAction(
  frameOperationId: string,
  settings: unknown,
): Promise<ActionResult> {
  const result = await frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await saveFramePatientSettings(db, {
        frameOperationId,
        settings,
        actor: user.username,
      });
      return frameOperationId;
    },
  );
  if (!result.error) revalidatePatients(frameOperationId);
  return result;
}
