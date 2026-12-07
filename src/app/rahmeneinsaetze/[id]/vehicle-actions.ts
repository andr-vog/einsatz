"use server";

import type { ActionResult } from "@/app/action-result";
import type { Crew } from "@/masterdata/master-data";
import { actorName } from "@/server/auth/users";
import { frameOperationOfVehicle } from "@/server/frame-operations/frame-operation-of";
import { crewFromAssignments } from "@/server/helfer/assignments";
import type { ForeignVehicleInput } from "@/server/vehicles/frame-operation-vehicles";
import {
  acknowledgeSpeechRequest,
  addVehicleToSingleIncident,
  assignVehicle,
  createVehicleSymbol,
  deployForeignVehicleDirect,
  deployVehicle,
  linkVehicleSymbol,
  releaseVehicle,
  removeVehicleFromSingleIncident,
  requestSpeech,
  returnVehicleToPool,
  setVehicleCrew,
  setVehicleStatus,
} from "@/server/vehicles/frame-operation-vehicles";
import { frameOperationAction } from "./frame-operation-action";

/** Setzt ein Fahrzeug der Stammdaten in den Rahmeneinsatz ein (Führung, Admin). */
export async function deployVehicleAction(
  frameOperationId: string,
  vehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await deployVehicle(db, {
        frameOperationId,
        vehicleId,
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
}

/**
 * Setzt ein Fremdfahrzeug nur für diesen Rahmeneinsatz ein, ohne Stammdaten;
 * im Einzeleinsatz gleich in seinen Einsatz (Führung, Admin).
 */
export async function deployForeignVehicleAction(
  frameOperationId: string,
  vehicle: ForeignVehicleInput,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await deployForeignVehicleDirect(db, {
        frameOperationId,
        vehicle,
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
}

/** Löst ein eingesetztes Fahrzeug heraus (Führung, Admin). */
export async function releaseVehicleAction(
  frameOperationVehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      releaseVehicle(db, {
        id: frameOperationVehicleId,
        actor: actorName(user),
      }),
  );
}

/** „Fahrzeug hinzufügen“ im Einzeleinsatz: einsetzen und E 1 zuweisen (Führung, Admin). */
export async function addVehicleToSingleIncidentAction(
  frameOperationId: string,
  vehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-führen", frameOperation: frameOperationId },
    async (db, user) => {
      await addVehicleToSingleIncident(db, {
        frameOperationId,
        vehicleId,
        actor: actorName(user),
      });
      return frameOperationId;
    },
  );
}

/** „Entfernen“ im Einzeleinsatz: aus E 1 zurück und herauslösen (Führung, Admin). */
export async function removeVehicleFromSingleIncidentAction(
  frameOperationVehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-führen",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      removeVehicleFromSingleIncident(db, {
        id: frameOperationVehicleId,
        actor: actorName(user),
      }),
  );
}

/** Ändert den FMS-Zustand eines eingesetzten Fahrzeugs (auch Führungsassistenz). */
export async function setVehicleStatusAction(
  frameOperationVehicleId: string,
  status: number,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      setVehicleStatus(db, {
        id: frameOperationVehicleId,
        status,
        actor: actorName(user),
      }),
  );
}

/** Hält einen Sprechwunsch (5) oder priorisierten (0) fest (auch Führungsassistenz). */
export async function requestSpeechAction(
  frameOperationVehicleId: string,
  request: number,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      requestSpeech(db, {
        id: frameOperationVehicleId,
        request,
        actor: actorName(user),
      }),
  );
}

/** Quittiert den offenen Sprechwunsch (auch Führungsassistenz). */
export async function acknowledgeSpeechRequestAction(
  frameOperationVehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      acknowledgeSpeechRequest(db, {
        id: frameOperationVehicleId,
        actor: actorName(user),
      }),
  );
}

/** Ändert die Besatzung F/UF/E eines eingesetzten Fahrzeugs (auch Führungsassistenz). */
export async function setVehicleCrewAction(
  frameOperationVehicleId: string,
  crew: Crew,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      setVehicleCrew(db, {
        id: frameOperationVehicleId,
        crew,
        actor: actorName(user),
      }),
  );
}

/**
 * „Aus Einteilung übernehmen“: Die von Hand gesetzte Besatzung folgt wieder
 * der Einteilung (auch Führungsassistenz, wie die Besatzung selbst).
 */
export async function crewFromAssignmentsAction(
  frameOperationVehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      crewFromAssignments(db, frameOperationVehicleId, actorName(user)),
  );
}

/**
 * Verknüpft ein eingesetztes Fahrzeug mit einem Kartenzeichen seines
 * Rahmeneinsatzes, `null` löst die Verknüpfung (Kartenarbeit, auch Führungsassistenz).
 */
export async function linkVehicleSymbolAction(
  frameOperationVehicleId: string,
  mapSymbolId: string | null,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      linkVehicleSymbol(db, {
        id: frameOperationVehicleId,
        mapSymbolId,
        actor: actorName(user),
      }),
  );
}

/** Legt für das Fahrzeug ein Kartenzeichen an `lat`/`lng` an und verknüpft es. */
export async function createVehicleSymbolAction(
  frameOperationVehicleId: string,
  lat: number,
  lng: number,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      createVehicleSymbol(db, {
        id: frameOperationVehicleId,
        lat,
        lng,
        actor: actorName(user),
      }),
  );
}

/**
 * Weist ein eingesetztes Fahrzeug einem offenen Einsatz seines Rahmeneinsatzes
 * zu, auch direkt aus einem anderen (auch Führungsassistenz).
 */
export async function assignVehicleAction(
  frameOperationVehicleId: string,
  incidentId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    async (db, user) => {
      const vehicle = await assignVehicle(db, {
        id: frameOperationVehicleId,
        incidentId,
        actor: actorName(user),
      });
      return vehicle.frameOperationId;
    },
  );
}

/** Holt ein zugewiesenes Fahrzeug in den Pool zurück (auch Führungsassistenz). */
export async function returnVehicleToPoolAction(
  frameOperationVehicleId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfVehicle(frameOperationVehicleId),
    },
    (db, user) =>
      returnVehicleToPool(db, {
        id: frameOperationVehicleId,
        actor: actorName(user),
      }),
  );
}
