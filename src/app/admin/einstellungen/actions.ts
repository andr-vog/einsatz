"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/app/action-result";
import { requireRight } from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { setTwoFactorForAll } from "@/server/settings/app-settings";
import { ValidationError } from "@/server/validation";

export async function setTwoFactorForAllAction(
  value: boolean,
): Promise<ActionResult> {
  const admin = await requireRight("einstellungen-ändern");
  try {
    await setTwoFactorForAll(getDb(), value, admin.username);
  } catch (error) {
    if (error instanceof ValidationError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin/einstellungen");
  return {};
}
