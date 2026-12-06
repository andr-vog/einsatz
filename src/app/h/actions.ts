"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { requireHelfer } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { markPresent } from "@/server/helfer/registration";
import { ValidationError } from "@/server/validation";

/**
 * „Ich bin da“: Der angemeldete Helfer hat den Registrierungs-QR gescannt und
 * ist im Rahmeneinsatz anwesend.
 */
export async function markPresentAction(
  code: unknown,
): Promise<ActionResult & { frameOperation?: string }> {
  const user = await requireHelfer();
  try {
    const { name } = await markPresent(getDb(), code, user);
    revalidatePath("/h");
    return { frameOperation: name };
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
}
