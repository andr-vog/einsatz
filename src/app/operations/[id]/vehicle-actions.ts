"use server";

import type { ActionResult } from "@/app/action-result";
import type { Crew } from "@/masterdata/master-data";
import { operationOfVehicle } from "@/server/operations/operation-of";
import {
  acknowledgeSpeechRequest,
  createVehicleSymbol,
  deployVehicle,
  linkVehicleSymbol,
  releaseVehicle,
  requestSpeech,
  setVehicleCrew,
  setVehicleStatus,
} from "@/server/vehicles/operation-vehicles";
import { operationAction } from "./operation-action";

/** Setzt ein Fahrzeug der Stammdaten in den Einsatz ein (Führung, Admin). */
export async function deployVehicleAction(
  operationId: string,
  vehicleId: string,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-führen", operation: operationId },
    async (db, user) => {
      await deployVehicle(db, {
        operationId,
        vehicleId,
        actor: user.username,
      });
      return operationId;
    },
  );
}

/** Löst ein eingesetztes Fahrzeug heraus (Führung, Admin). */
export async function releaseVehicleAction(
  operationVehicleId: string,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-führen",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      releaseVehicle(db, { id: operationVehicleId, actor: user.username }),
  );
}

/** Ändert den FMS-Zustand eines eingesetzten Fahrzeugs (auch Mitarbeit). */
export async function setVehicleStatusAction(
  operationVehicleId: string,
  status: number,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      setVehicleStatus(db, {
        id: operationVehicleId,
        status,
        actor: user.username,
      }),
  );
}

/** Hält einen Sprechwunsch (5) oder priorisierten (0) fest (auch Mitarbeit). */
export async function requestSpeechAction(
  operationVehicleId: string,
  request: number,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      requestSpeech(db, {
        id: operationVehicleId,
        request,
        actor: user.username,
      }),
  );
}

/** Quittiert den offenen Sprechwunsch (auch Mitarbeit). */
export async function acknowledgeSpeechRequestAction(
  operationVehicleId: string,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      acknowledgeSpeechRequest(db, {
        id: operationVehicleId,
        actor: user.username,
      }),
  );
}

/** Ändert die Besatzung F/UF/E eines eingesetzten Fahrzeugs (auch Mitarbeit). */
export async function setVehicleCrewAction(
  operationVehicleId: string,
  crew: Crew,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      setVehicleCrew(db, {
        id: operationVehicleId,
        crew,
        actor: user.username,
      }),
  );
}

/**
 * Verknüpft ein eingesetztes Fahrzeug mit einem Kartenzeichen seines
 * Einsatzes, `null` löst die Verknüpfung (Kartenarbeit, auch Mitarbeit).
 */
export async function linkVehicleSymbolAction(
  operationVehicleId: string,
  mapSymbolId: string | null,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      linkVehicleSymbol(db, {
        id: operationVehicleId,
        mapSymbolId,
        actor: user.username,
      }),
  );
}

/** Legt für das Fahrzeug ein Kartenzeichen an `lat`/`lng` an und verknüpft es. */
export async function createVehicleSymbolAction(
  operationVehicleId: string,
  lat: number,
  lng: number,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfVehicle(operationVehicleId),
    },
    (db, user) =>
      createVehicleSymbol(db, {
        id: operationVehicleId,
        lat,
        lng,
        actor: user.username,
      }),
  );
}
