"use server";

import type { ActionResult } from "@/app/action-result";
import type { SymbolComposition } from "@/map/composition";
import { hasRight } from "@/server/auth/permissions";
import { actorName } from "@/server/auth/users";
import {
  createMapSymbol,
  deleteMapSymbol,
  moveMapSymbol,
  updateMapSymbolComposition,
} from "@/server/mapsymbols/map-symbols";
import { frameOperationAction } from "./frame-operation-action";

export async function placeMapSymbolAction(
  frameOperationId: string,
  composition: SymbolComposition,
  lat: number,
  lng: number,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await createMapSymbol(db, { frameOperationId, composition, lat, lng });
      return frameOperationId;
    },
  );
}

export async function moveMapSymbolAction(
  frameOperationId: string,
  id: string,
  lat: number,
  lng: number,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await moveMapSymbol(db, frameOperationId, id, lat, lng);
      return frameOperationId;
    },
  );
}

export async function updateMapSymbolCompositionAction(
  frameOperationId: string,
  id: string,
  composition: SymbolComposition,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db) => {
      await updateMapSymbolComposition(db, frameOperationId, id, composition);
      return frameOperationId;
    },
  );
}

export async function deleteMapSymbolAction(
  frameOperationId: string,
  id: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      await deleteMapSymbol(
        db,
        frameOperationId,
        id,
        actorName(user),
        hasRight(user.role, "einsätze-führen"),
      );
      return frameOperationId;
    },
  );
}
