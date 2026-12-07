"use server";

import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import { addPresent, assign, endAssignment } from "@/server/helfer/assignments";
import { frameOperationAction } from "./frame-operation-action";

/*
 * Einteilung (Spezifikation 24): Admin und Führung teilen Anwesende der
 * Führung, einem Fahrzeug oder Trupp, einer UHS oder einem
 * Bereitstellungsraum zu.
 */

/** Teilt eine Person ein oder wechselt ihre Einteilung. */
export async function assignAction(
  frameOperationId: string,
  input: unknown,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsatz-leiten", frameOperation: frameOperationId },
    async (db, user) => {
      await assign(db, frameOperationId, input, actorName(user));
      return frameOperationId;
    },
  );
}

/**
 * Beendet die Einteilung einer Person; mit `leave` ist sie auch nicht mehr
 * anwesend.
 */
export async function endAssignmentAction(
  frameOperationId: string,
  userId: string,
  leave: boolean,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsatz-leiten", frameOperation: frameOperationId },
    async (db, user) => {
      await endAssignment(db, frameOperationId, userId, actorName(user), {
        leave: leave === true,
      });
      return frameOperationId;
    },
  );
}

/** Trägt eine Person als anwesend ein, die ohne Registrierungs-QR kam. */
export async function addPresentAction(
  frameOperationId: string,
  userId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsatz-leiten", frameOperation: frameOperationId },
    async (db, user) => {
      await addPresent(db, frameOperationId, userId, actorName(user));
      return frameOperationId;
    },
  );
}
