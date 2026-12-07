"use server";

import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import {
  createRegistrationCode,
  resolveRegistration,
  revokeRegistrationCode,
} from "@/server/helfer/registration";
import { frameOperationAction } from "./frame-operation-action";

/**
 * Erzeugt den Registrierungs-QR des Rahmeneinsatzes (Spezifikation 24); ein
 * bisheriger gilt danach nicht mehr. Nur Admin und Führung.
 */
export async function createRegistrationCodeAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsatz-leiten", frameOperation: frameOperationId },
    async (db, user) => {
      await createRegistrationCode(db, frameOperationId, actorName(user));
      return frameOperationId;
    },
  );
}

/** Widerruft den Registrierungs-QR, etwa wenn er weitergegeben wurde. */
export async function revokeRegistrationCodeAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsatz-leiten", frameOperation: frameOperationId },
    async (db, user) => {
      await revokeRegistrationCode(db, frameOperationId, actorName(user));
      return frameOperationId;
    },
  );
}

/**
 * Bestätigt oder lehnt eine Registrierung auf den Namen eines vorab
 * angelegten Helfers ab.
 */
export async function resolveRegistrationAction(
  frameOperationId: string,
  registrationId: string,
  confirm: boolean,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsatz-leiten", frameOperation: frameOperationId },
    async (db, user) => {
      await resolveRegistration(
        db,
        frameOperationId,
        registrationId,
        confirm,
        actorName(user),
      );
      return frameOperationId;
    },
  );
}
