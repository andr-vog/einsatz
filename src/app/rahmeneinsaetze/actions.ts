"use server";

import { redirect } from "next/navigation";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { createFrameOperation } from "@/server/frame-operations/create-frame-operation";
import {
  formText,
  INVALID_FORM_DATA,
  ValidationError,
} from "@/server/validation";
import type { FrameOperationFormState } from "./NewFrameOperationForm";

export async function createFrameOperationAction(
  _prev: FrameOperationFormState,
  formData: FormData,
): Promise<FrameOperationFormState> {
  await requireRight("einsätze-führen");
  if (!(formData instanceof FormData)) return { error: INVALID_FORM_DATA };
  let frameOperationId: string;
  try {
    const name = formText(formData, "name", "Die Bezeichnung");
    const description = formText(formData, "description", "Die Beschreibung");
    const frameOperation = await createFrameOperation(getDb(), {
      name,
      description,
    });
    frameOperationId = frameOperation.id;
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }

  redirect(`/rahmeneinsaetze/${frameOperationId}`);
}
