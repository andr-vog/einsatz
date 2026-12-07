"use server";

import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import { frameOperationOfStagingStay } from "@/server/frame-operations/frame-operation-of";
import {
  type ArrivalInput,
  acceptVehicle,
  type DepartureInput,
  departVehicle,
} from "@/server/staging/staging-stays";
import { frameOperationAction } from "./frame-operation-action";

/** „Fahrzeug annehmen“ im Bereitstellungsraum (Spezifikation 19). */
export async function acceptVehicleAction(
  frameOperationId: string,
  stationId: string,
  arrival: ArrivalInput,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      await acceptVehicle(db, {
        frameOperationId,
        stationId,
        arrival,
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
}

/** „Abgang“ eines Fahrzeugs aus dem Bereitstellungsraum. */
export async function departVehicleAction(
  stayId: string,
  departure: DepartureInput,
  departedAt: string | null,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfStagingStay(stayId),
    },
    (db, user) =>
      departVehicle(db, {
        stayId,
        departure,
        departedAt,
        actor: actorName(user),
      }),
  );
}
