"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import type { Db } from "@/server/db/db";
import {
  closeOperation,
  reopenOperation,
} from "@/server/operations/operation-lifecycle";
import { operationAction } from "./[id]/operation-action";

export async function closeOperationAction(
  operationId: string,
): Promise<ActionResult> {
  return changeStatus(operationId, closeOperation);
}

export async function reopenOperationAction(
  operationId: string,
): Promise<ActionResult> {
  return changeStatus(operationId, reopenOperation);
}

// Wie jede Einsatz-Action, nur zeigt auch die Übersicht den neuen Status.
async function changeStatus(
  operationId: string,
  change: (db: Db, operationId: string) => Promise<void>,
): Promise<ActionResult> {
  const result = await operationAction(
    { right: "einsätze-führen", operation: operationId },
    async (db) => {
      await change(db, operationId);
      return operationId;
    },
  );
  if (!result.error) revalidatePath("/operations");
  return result;
}
