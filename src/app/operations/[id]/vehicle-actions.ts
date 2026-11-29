"use server";

import type { ActionResult } from "@/app/action-result";
import { operationOfVehicle } from "@/server/operations/operation-of";
import {
  deployVehicle,
  releaseVehicle,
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
